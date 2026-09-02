-- Sermon ingestion (E2).
--
-- Per-church isolation is the security boundary of this subsystem.
-- sermon_chunks carries churchId directly rather than reaching it through a
-- join, so a retrieval filter cannot be omitted by accident at a call site.
--
-- Transcripts are encrypted at rest: a sermon names real congregants and
-- describes their circumstances, which is personal data about people who never
-- signed up for MyVow.
--
-- Takedown deletes chunks, embeddings and the stored object, keeping only a
-- tombstone. Hiding a row while the transcript and index remain would leave
-- the copyrighted expression in the database and still reachable by search.

CREATE EXTENSION IF NOT EXISTS vector;

-- CreateEnum
CREATE TYPE "SermonStatus" AS ENUM ('PENDING', 'TRANSCRIBING', 'CHUNKING', 'EMBEDDING', 'READY', 'FAILED', 'TAKEN_DOWN');

-- CreateEnum
CREATE TYPE "SermonSourceType" AS ENUM ('AUDIO', 'TEXT');

-- CreateEnum
CREATE TYPE "SermonJobKind" AS ENUM ('TRANSCRIBE', 'EMBED');

-- CreateEnum
CREATE TYPE "SermonJobStatus" AS ENUM ('QUEUED', 'RUNNING', 'DONE', 'FAILED');

-- AlterTable
ALTER TABLE "churches" ADD COLUMN     "strikeCount" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "sermons" (
    "id" UUID NOT NULL,
    "churchId" UUID NOT NULL,
    "title" VARCHAR(300) NOT NULL,
    "preacher" VARCHAR(200),
    "preachedOn" DATE,
    "sourceType" "SermonSourceType" NOT NULL,
    "storageKey" VARCHAR(500),
    "mimeType" VARCHAR(120),
    "status" "SermonStatus" NOT NULL DEFAULT 'PENDING',
    "durationSeconds" INTEGER,
    "encryptedTranscript" BYTEA,
    "keyVersion" INTEGER,
    "takedownAt" TIMESTAMPTZ(6),
    "takedownReason" VARCHAR(500),
    "takedownRequester" VARCHAR(200),
    "lastError" VARCHAR(1000),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "sermons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sermon_chunks" (
    "id" UUID NOT NULL,
    "sermonId" UUID NOT NULL,
    "churchId" UUID NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "embedding" vector(1536),
    "startsAtSeconds" INTEGER,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sermon_chunks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sermon_attestations" (
    "id" UUID NOT NULL,
    "sermonId" UUID NOT NULL,
    "attestedByUserId" VARCHAR(64) NOT NULL,
    "termsText" TEXT NOT NULL,
    "termsHash" VARCHAR(64) NOT NULL,
    "termsVersion" INTEGER NOT NULL,
    "attestedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ipAddress" VARCHAR(45),
    "userAgent" VARCHAR(300),

    CONSTRAINT "sermon_attestations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sermon_jobs" (
    "id" UUID NOT NULL,
    "sermonId" UUID NOT NULL,
    "kind" "SermonJobKind" NOT NULL,
    "status" "SermonJobStatus" NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" VARCHAR(1000),
    "runAfter" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "sermon_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sermons_churchId_status_idx" ON "sermons"("churchId", "status");

-- CreateIndex
CREATE INDEX "sermon_chunks_churchId_idx" ON "sermon_chunks"("churchId");

-- CreateIndex
CREATE UNIQUE INDEX "sermon_chunks_sermonId_ordinal_key" ON "sermon_chunks"("sermonId", "ordinal");

-- CreateIndex
CREATE UNIQUE INDEX "sermon_attestations_sermonId_key" ON "sermon_attestations"("sermonId");

-- CreateIndex
CREATE INDEX "sermon_jobs_status_runAfter_idx" ON "sermon_jobs"("status", "runAfter");

-- AddForeignKey
ALTER TABLE "sermons" ADD CONSTRAINT "sermons_churchId_fkey" FOREIGN KEY ("churchId") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sermon_chunks" ADD CONSTRAINT "sermon_chunks_sermonId_fkey" FOREIGN KEY ("sermonId") REFERENCES "sermons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sermon_attestations" ADD CONSTRAINT "sermon_attestations_sermonId_fkey" FOREIGN KEY ("sermonId") REFERENCES "sermons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sermon_jobs" ADD CONSTRAINT "sermon_jobs_sermonId_fkey" FOREIGN KEY ("sermonId") REFERENCES "sermons"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Approximate nearest-neighbour index for cosine distance.
--
-- ivfflat needs rows present to build meaningful lists; on an empty table it
-- is created and simply becomes useful as data arrives. lists = 100 suits a
-- small corpus -- revisit past roughly 100k chunks per church.
CREATE INDEX "sermon_chunks_embedding_idx"
  ON "sermon_chunks" USING ivfflat ("embedding" vector_cosine_ops) WITH (lists = 100);

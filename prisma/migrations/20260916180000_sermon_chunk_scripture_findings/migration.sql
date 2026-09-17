-- Scripture inside a church's sermon is judged against the corpus like any
-- other (src/lib/scripture/sermon-scan.ts). What the check finds is stored on
-- the passage it was found in, so answer-time screening can cut it and the
-- church can be shown which sermons carry scripture that could not be
-- verified. The passage content itself is never altered.
--
-- Existing rows arrive with a NULL revision: never checked. The sermon-jobs
-- sweep checks them, and answer-time screening judges every passage it
-- returns regardless, so nothing already indexed escapes.
--
-- The generated diff also emitted DROP INDEX "sermon_chunks_embedding_idx";
-- it was stripped, as in every migration since 20260909000000. Prisma cannot
-- see the pgvector index and always proposes dropping it.

-- AlterTable
ALTER TABLE "sermon_chunks" ADD COLUMN     "scriptureCheckRevision" INTEGER,
ADD COLUMN     "scriptureCheckedAt" TIMESTAMPTZ(6),
ADD COLUMN     "scriptureFindingCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "scriptureFindings" JSONB;

-- A count can never go below zero; a negative one would hide a finding from
-- the church's report.
ALTER TABLE "sermon_chunks" ADD CONSTRAINT "sermon_chunks_scriptureFindingCount_nonneg"
  CHECK ("scriptureFindingCount" >= 0);

-- CreateIndex
CREATE INDEX "sermon_chunks_scriptureCheckRevision_idx" ON "sermon_chunks"("scriptureCheckRevision");

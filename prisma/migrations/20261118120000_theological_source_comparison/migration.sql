-- Theological Source Comparison Engine.
--
-- The research instrument: a question, the positions actually held on it, the
-- named people who hold them, the arguments they make, and which passages the
-- disagreement really turns on. Multi-tenant and multi-tradition by
-- construction -- a source belongs to an organisation (congregation, college,
-- journal, lectureship, publisher) which optionally belongs to a tradition,
-- and the engine compares ACROSS both.
--
-- The tenancy decision this migration encodes
-- ===========================================
-- Sermon ingestion promises a church that its preaching is never pooled with
-- anyone else's. That promise is kept here. theological_sources.sermonId is
-- NULL for every sermon until a church publishes one on purpose, and
-- publishing beyond the tenant requires a rights attestation that two CHECK
-- constraints below refuse to let anybody skip.
--
-- Published sermon text is NOT copied into source_passages. Retrieval reads
-- sermon_chunks for a sermon-backed source, so the existing takedown path --
-- which purges those chunks -- keeps working byte-for-byte and there is no
-- second copy of a transcript for a later takedown to miss. The CHECK on
-- source_passages enforces the other half: only a source with sermonId NULL
-- may have passages of its own.
--
-- Vectors
-- =======
-- source_passages.embedding is vector(384), the same model and width as
-- sermon_chunks.embedding (BAAI/bge-small-en-v1.5). It MUST stay equal: the
-- comparison query reads both tables in one UNION and two widths would make
-- that query impossible to write correctly. EMBEDDING_DIMENSIONS in
-- src/lib/sermons/embedding-config.ts is the one source of truth.
--
-- Row-level security
-- ==================
-- Every new table is ENABLEd and FORCEd with no permissive policy, which is
-- the fail-closed default established by
-- 20261104210000_postgres_rls_phase3_all_tables. Nothing reads these tables on
-- the restricted role today; wire a withRls() path to one and it returns
-- nothing until a later migration gives it a policy, which is the designed
-- direction to fail in.

CREATE EXTENSION IF NOT EXISTS vector;

-- CreateEnum
CREATE TYPE "SourceVisibility" AS ENUM ('PRIVATE', 'TENANT', 'SHARED_RESEARCH', 'PUBLIC');

-- CreateEnum
CREATE TYPE "TheologicalSourceKind" AS ENUM ('SERMON', 'LECTURE', 'DEBATE', 'CLASS', 'BOOK', 'ARTICLE', 'COMMENTARY', 'PERIODICAL', 'POSITION_PAPER');

-- CreateEnum
CREATE TYPE "SourceOrganisationKind" AS ENUM ('CONGREGATION', 'COLLEGE', 'SCHOOL_OF_PREACHING', 'LECTURESHIP', 'JOURNAL', 'PUBLISHER', 'PARACHURCH', 'OTHER');

-- CreateEnum
CREATE TYPE "TheologicalSourceStatus" AS ENUM ('DRAFT', 'INDEXING', 'READY', 'FAILED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "TheologicalEvidenceKind" AS ENUM ('SCRIPTURE', 'INTERPRETATION', 'INFERENCE', 'LEXICAL', 'TRADITION');

-- CreateEnum
CREATE TYPE "TheologicalQuestionStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'RETIRED');

-- AlterTable
ALTER TABLE "churches" ADD COLUMN     "theologyComparisonScope" VARCHAR(20) NOT NULL DEFAULT 'SHARED';

-- CreateTable
CREATE TABLE "theological_traditions" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(80) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "family" VARCHAR(120),
    "summary" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "theological_traditions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "source_organisations" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(100) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "kind" "SourceOrganisationKind" NOT NULL DEFAULT 'OTHER',
    "churchId" UUID,
    "traditionId" UUID,
    "city" VARCHAR(120),
    "region" VARCHAR(120),
    "country" VARCHAR(2),
    "website" VARCHAR(300),
    "addedByUserId" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "source_organisations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "theological_sources" (
    "id" UUID NOT NULL,
    "organisationId" UUID NOT NULL,
    "churchId" UUID,
    "traditionId" UUID,
    "sermonId" UUID,
    "kind" "TheologicalSourceKind" NOT NULL,
    "status" "TheologicalSourceStatus" NOT NULL DEFAULT 'DRAFT',
    "visibility" "SourceVisibility" NOT NULL DEFAULT 'TENANT',
    "title" VARCHAR(300) NOT NULL,
    "author" VARCHAR(200) NOT NULL,
    "authorRole" VARCHAR(160),
    "publishedOn" DATE,
    "sourceUrl" VARCHAR(500),
    "licenseNote" VARCHAR(255),
    "rightsAttestedByUserId" VARCHAR(64),
    "rightsAttestedAt" TIMESTAMPTZ(6),
    "withdrawnAt" TIMESTAMPTZ(6),
    "withdrawnReason" VARCHAR(500),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "theological_sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "source_passages" (
    "id" UUID NOT NULL,
    "sourceId" UUID NOT NULL,
    "visibility" "SourceVisibility" NOT NULL,
    "churchId" UUID,
    "ordinal" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "embedding" vector(384),
    "locator" VARCHAR(80),
    "scriptureFindings" JSONB,
    "scriptureFindingCount" INTEGER NOT NULL DEFAULT 0,
    "scriptureCheckRevision" INTEGER,
    "scriptureCheckedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "source_passages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "theological_questions" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(120) NOT NULL,
    "title" VARCHAR(300) NOT NULL,
    "summary" TEXT,
    "churchId" UUID,
    "visibility" "SourceVisibility" NOT NULL DEFAULT 'SHARED_RESEARCH',
    "status" "TheologicalQuestionStatus" NOT NULL DEFAULT 'DRAFT',
    "sharedConvictions" TEXT[],
    "openDisagreements" TEXT[],
    "curatedByUserId" TEXT,
    "anchorCitations" TEXT[],
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "theological_questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "theological_positions" (
    "id" UUID NOT NULL,
    "questionId" UUID NOT NULL,
    "slug" VARCHAR(120) NOT NULL,
    "label" VARCHAR(200) NOT NULL,
    "claim" TEXT NOT NULL,
    "summary" TEXT,
    "traditionId" UUID,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "theological_positions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "position_holders" (
    "id" UUID NOT NULL,
    "positionId" UUID NOT NULL,
    "sourceId" UUID NOT NULL,
    "holderName" VARCHAR(200) NOT NULL,
    "holderRole" VARCHAR(160),
    "organisationId" UUID,
    "traditionId" UUID,
    "stanceNote" VARCHAR(300),
    "excerpt" TEXT,
    "excerptLocator" VARCHAR(80),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "position_holders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "position_evidence" (
    "id" UUID NOT NULL,
    "positionId" UUID NOT NULL,
    "holderId" UUID,
    "kind" "TheologicalEvidenceKind" NOT NULL,
    "citations" TEXT[],
    "argument" TEXT NOT NULL,
    "citationsVerifiedAt" TIMESTAMPTZ(6),
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "position_evidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "comparison_brief_runs" (
    "id" UUID NOT NULL,
    "subjectId" UUID,
    "churchId" UUID,
    "questionId" UUID,
    "queryHash" VARCHAR(64) NOT NULL,
    "positionCount" INTEGER NOT NULL DEFAULT 0,
    "holderCount" INTEGER NOT NULL DEFAULT 0,
    "sourceCount" INTEGER NOT NULL DEFAULT 0,
    "traditionCount" INTEGER NOT NULL DEFAULT 0,
    "passageCount" INTEGER NOT NULL DEFAULT 0,
    "scopeBands" VARCHAR(80) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "comparison_brief_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "theological_traditions_slug_key" ON "theological_traditions"("slug");

-- CreateIndex
CREATE INDEX "theological_traditions_family_idx" ON "theological_traditions"("family");

-- CreateIndex
CREATE UNIQUE INDEX "source_organisations_slug_key" ON "source_organisations"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "source_organisations_churchId_key" ON "source_organisations"("churchId");

-- CreateIndex
CREATE INDEX "source_organisations_traditionId_idx" ON "source_organisations"("traditionId");

-- CreateIndex
CREATE INDEX "source_organisations_kind_idx" ON "source_organisations"("kind");

-- CreateIndex
CREATE UNIQUE INDEX "theological_sources_sermonId_key" ON "theological_sources"("sermonId");

-- CreateIndex
CREATE INDEX "theological_sources_visibility_status_idx" ON "theological_sources"("visibility", "status");

-- CreateIndex
CREATE INDEX "theological_sources_churchId_visibility_idx" ON "theological_sources"("churchId", "visibility");

-- CreateIndex
CREATE INDEX "theological_sources_organisationId_idx" ON "theological_sources"("organisationId");

-- CreateIndex
CREATE INDEX "theological_sources_traditionId_idx" ON "theological_sources"("traditionId");

-- CreateIndex
CREATE UNIQUE INDEX "source_passages_sourceId_ordinal_key" ON "source_passages"("sourceId", "ordinal");

-- CreateIndex
CREATE INDEX "source_passages_visibility_idx" ON "source_passages"("visibility");

-- CreateIndex
CREATE INDEX "source_passages_churchId_idx" ON "source_passages"("churchId");

-- CreateIndex
CREATE INDEX "source_passages_scriptureCheckRevision_idx" ON "source_passages"("scriptureCheckRevision");

-- CreateIndex
CREATE UNIQUE INDEX "theological_questions_slug_key" ON "theological_questions"("slug");

-- CreateIndex
CREATE INDEX "theological_questions_status_visibility_idx" ON "theological_questions"("status", "visibility");

-- CreateIndex
CREATE INDEX "theological_questions_churchId_status_idx" ON "theological_questions"("churchId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "theological_positions_questionId_slug_key" ON "theological_positions"("questionId", "slug");

-- CreateIndex
CREATE INDEX "theological_positions_questionId_sortOrder_idx" ON "theological_positions"("questionId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "position_holders_positionId_sourceId_holderName_key" ON "position_holders"("positionId", "sourceId", "holderName");

-- CreateIndex
CREATE INDEX "position_holders_sourceId_idx" ON "position_holders"("sourceId");

-- CreateIndex
CREATE INDEX "position_holders_organisationId_idx" ON "position_holders"("organisationId");

-- CreateIndex
CREATE INDEX "position_evidence_positionId_sortOrder_idx" ON "position_evidence"("positionId", "sortOrder");

-- CreateIndex
CREATE INDEX "position_evidence_holderId_idx" ON "position_evidence"("holderId");

-- CreateIndex
CREATE INDEX "position_evidence_kind_idx" ON "position_evidence"("kind");

-- CreateIndex
CREATE INDEX "comparison_brief_runs_churchId_createdAt_idx" ON "comparison_brief_runs"("churchId", "createdAt");

-- CreateIndex
CREATE INDEX "comparison_brief_runs_queryHash_idx" ON "comparison_brief_runs"("queryHash");

-- AddForeignKey
ALTER TABLE "source_organisations" ADD CONSTRAINT "source_organisations_churchId_fkey" FOREIGN KEY ("churchId") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "source_organisations" ADD CONSTRAINT "source_organisations_traditionId_fkey" FOREIGN KEY ("traditionId") REFERENCES "theological_traditions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "theological_sources" ADD CONSTRAINT "theological_sources_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "source_organisations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "theological_sources" ADD CONSTRAINT "theological_sources_churchId_fkey" FOREIGN KEY ("churchId") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "theological_sources" ADD CONSTRAINT "theological_sources_traditionId_fkey" FOREIGN KEY ("traditionId") REFERENCES "theological_traditions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "theological_sources" ADD CONSTRAINT "theological_sources_sermonId_fkey" FOREIGN KEY ("sermonId") REFERENCES "sermons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "source_passages" ADD CONSTRAINT "source_passages_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "theological_sources"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "theological_questions" ADD CONSTRAINT "theological_questions_churchId_fkey" FOREIGN KEY ("churchId") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "theological_positions" ADD CONSTRAINT "theological_positions_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "theological_questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "theological_positions" ADD CONSTRAINT "theological_positions_traditionId_fkey" FOREIGN KEY ("traditionId") REFERENCES "theological_traditions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "position_holders" ADD CONSTRAINT "position_holders_positionId_fkey" FOREIGN KEY ("positionId") REFERENCES "theological_positions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "position_holders" ADD CONSTRAINT "position_holders_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "theological_sources"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "position_holders" ADD CONSTRAINT "position_holders_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "source_organisations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "position_holders" ADD CONSTRAINT "position_holders_traditionId_fkey" FOREIGN KEY ("traditionId") REFERENCES "theological_traditions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "position_evidence" ADD CONSTRAINT "position_evidence_positionId_fkey" FOREIGN KEY ("positionId") REFERENCES "theological_positions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "position_evidence" ADD CONSTRAINT "position_evidence_holderId_fkey" FOREIGN KEY ("holderId") REFERENCES "position_holders"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ============================================================================
-- Hand-written below this line. `prisma migrate diff` cannot see any of it and
-- will not regenerate it; db:check cannot catch its absence either.
-- ============================================================================

-- A church's read scope is one of two values, not whatever a later code path
-- happens to write.
ALTER TABLE "churches"
  ADD CONSTRAINT "churches_theologyComparisonScope_check"
  CHECK ("theologyComparisonScope" IN ('SHARED', 'OWN_ONLY'));

-- A source belongs to exactly one kind of owner.
--
-- churchId set means a platform tenant owns it and the tenancy half of the
-- visibility predicate applies. Null means an institutional source with no
-- tenant behind it, which can only ever be SHARED_RESEARCH or PUBLIC: a
-- TENANT-visible source with no tenant is unreachable by anybody, and a
-- PRIVATE one with no owner is unreachable even by its owner. Both are
-- mistakes rather than configurations, so they are refused here.
ALTER TABLE "theological_sources"
  ADD CONSTRAINT "theological_sources_owner_scope_check"
  CHECK (
    "churchId" IS NOT NULL
    OR "visibility" IN ('SHARED_RESEARCH', 'PUBLIC')
  );

-- Publishing past the owning tenant requires the rights attestation.
--
-- The write path checks this first and refuses with a reason the uploader can
-- act on. The constraint is the backstop: it is what makes "no source left the
-- tenant without somebody confirming the rights" a property of the database
-- rather than a property of one code path staying correct.
ALTER TABLE "theological_sources"
  ADD CONSTRAINT "theological_sources_rights_attested_check"
  CHECK (
    "visibility" IN ('PRIVATE', 'TENANT')
    OR ("rightsAttestedByUserId" IS NOT NULL AND "rightsAttestedAt" IS NOT NULL)
  );

-- A withdrawn source carries its reason, and a source with a reason is
-- withdrawn. A tombstone that does not say why is not evidence of anything.
ALTER TABLE "theological_sources"
  ADD CONSTRAINT "theological_sources_withdrawal_check"
  CHECK (("withdrawnAt" IS NULL) = ("withdrawnReason" IS NULL));

-- Only a non-sermon source may hold passages of its own.
--
-- This is the constraint that keeps a published sermon's transcript in exactly
-- one place. A trigger rather than a CHECK because the condition lives on the
-- parent row, and a CHECK cannot read another table.
CREATE OR REPLACE FUNCTION "source_passages_refuse_sermon_backed"()
RETURNS TRIGGER AS $$
DECLARE
  backing UUID;
BEGIN
  SELECT "sermonId" INTO backing
    FROM "theological_sources"
   WHERE "id" = NEW."sourceId";

  IF backing IS NOT NULL THEN
    RAISE EXCEPTION
      'source_passages: source % is backed by sermon %; its passages are sermon_chunks rows, not source_passages rows',
      NEW."sourceId", backing;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "source_passages_refuse_sermon_backed_trg"
  BEFORE INSERT OR UPDATE OF "sourceId" ON "source_passages"
  FOR EACH ROW EXECUTE FUNCTION "source_passages_refuse_sermon_backed"();

-- A passage's denormalised visibility and churchId must match its source.
--
-- The read path filters the passage row, not the source row, for the same
-- reason sermon retrieval filters the chunk: a boundary reached through a join
-- is a boundary a call site can omit. That only holds while the denormalised
-- columns are true, so the database keeps them true instead of trusting the
-- write path to.
CREATE OR REPLACE FUNCTION "source_passages_sync_visibility"()
RETURNS TRIGGER AS $$
DECLARE
  src RECORD;
BEGIN
  SELECT "visibility", "churchId" INTO src
    FROM "theological_sources"
   WHERE "id" = NEW."sourceId";

  -- This trigger fires BEFORE the foreign key is checked, so a passage naming
  -- a source that does not exist would otherwise fail on a NOT NULL violation
  -- against a column the caller never set. Say what is actually wrong.
  IF NOT FOUND THEN
    RAISE EXCEPTION 'source_passages: no theological_sources row with id %', NEW."sourceId";
  END IF;

  NEW."visibility" := src."visibility";
  NEW."churchId"   := src."churchId";
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "source_passages_sync_visibility_trg"
  BEFORE INSERT OR UPDATE OF "sourceId" ON "source_passages"
  FOR EACH ROW EXECUTE FUNCTION "source_passages_sync_visibility"();

-- And when a source's visibility changes, its passages follow in the same
-- transaction. A church narrowing a source from SHARED_RESEARCH to TENANT
-- expects that to take effect immediately; leaving the passages behind would
-- keep them rankable for every other tenant until something happened to
-- rewrite them.
CREATE OR REPLACE FUNCTION "theological_sources_cascade_visibility"()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW."visibility" IS DISTINCT FROM OLD."visibility"
     OR NEW."churchId" IS DISTINCT FROM OLD."churchId" THEN
    UPDATE "source_passages"
       SET "visibility" = NEW."visibility",
           "churchId"   = NEW."churchId"
     WHERE "sourceId" = NEW."id";
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "theological_sources_cascade_visibility_trg"
  AFTER UPDATE OF "visibility", "churchId" ON "theological_sources"
  FOR EACH ROW EXECUTE FUNCTION "theological_sources_cascade_visibility"();

-- Approximate nearest-neighbour index for cosine distance, matching
-- sermon_chunks_embedding_idx in method, opclass and list count so the two
-- halves of the UNION behave alike. ivfflat needs rows to build meaningful
-- lists; on an empty table it is created and becomes useful as data arrives.
CREATE INDEX "source_passages_embedding_idx"
  ON "source_passages" USING ivfflat ("embedding" vector_cosine_ops) WITH (lists = 100);

-- Row-level security: enabled, forced, no permissive policy. Fail-closed,
-- matching 20261104210000_postgres_rls_phase3_all_tables.
ALTER TABLE "theological_traditions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "theological_traditions" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "source_organisations"   ENABLE ROW LEVEL SECURITY;
ALTER TABLE "source_organisations"   FORCE  ROW LEVEL SECURITY;
ALTER TABLE "theological_sources"    ENABLE ROW LEVEL SECURITY;
ALTER TABLE "theological_sources"    FORCE  ROW LEVEL SECURITY;
ALTER TABLE "source_passages"        ENABLE ROW LEVEL SECURITY;
ALTER TABLE "source_passages"        FORCE  ROW LEVEL SECURITY;
ALTER TABLE "theological_questions"  ENABLE ROW LEVEL SECURITY;
ALTER TABLE "theological_questions"  FORCE  ROW LEVEL SECURITY;
ALTER TABLE "theological_positions"  ENABLE ROW LEVEL SECURITY;
ALTER TABLE "theological_positions"  FORCE  ROW LEVEL SECURITY;
ALTER TABLE "position_holders"       ENABLE ROW LEVEL SECURITY;
ALTER TABLE "position_holders"       FORCE  ROW LEVEL SECURITY;
ALTER TABLE "position_evidence"      ENABLE ROW LEVEL SECURITY;
ALTER TABLE "position_evidence"      FORCE  ROW LEVEL SECURITY;
ALTER TABLE "comparison_brief_runs"  ENABLE ROW LEVEL SECURITY;
ALTER TABLE "comparison_brief_runs"  FORCE  ROW LEVEL SECURITY;

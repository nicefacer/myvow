-- A library holds more than sermons.
--
-- DEVIATION FROM THE PLAN, deliberately. The plan folded everything into one
-- sourceType -- SERMON_AUDIO, SERMON_TEXT, LESSON, BOOK, ARTICLE and the rest
-- -- but that list mixes two different questions, and the pipeline needs them
-- apart:
--
--   * sourceType answers "what must the pipeline DO with this": transcribe
--     audio, embed pasted text, extract a file. ingest.ts and
--     azure-pipeline.ts branch on it today, and a BOOK value would fall
--     through every one of those branches.
--   * kind answers "what IS this": a sermon, a lesson, a book. Nothing in the
--     pipeline branches on it; it shapes attribution and lets a reader filter.
--
-- One enum carrying both would mean BOOK did not say whether it arrived as a
-- PDF or pasted text, which is the only thing the pipeline needs to know.
--
-- DOCUMENT joins sourceType for files that go through
-- src/lib/knowledge/extract. Existing rows keep AUDIO or TEXT and become
-- kind = SERMON, which is what every one of them is.

-- CreateEnum
CREATE TYPE "KnowledgeDocumentKind" AS ENUM (
  'SERMON',
  'LESSON',
  'BIBLE_CLASS',
  'BOOK',
  'ARTICLE',
  'LECTURE',
  'COUNSELING_MATERIAL',
  'DEBATE',
  'PAPER',
  'CONFERENCE',
  'OTHER'
);

-- AlterEnum
-- Postgres 12 and later allow this inside a transaction as long as the new
-- value is not USED in the same transaction. Nothing below writes DOCUMENT.
ALTER TYPE "SermonSourceType" ADD VALUE IF NOT EXISTS 'DOCUMENT';

-- AlterTable
--
-- preacher -> author and preachedOn -> publishedOn: a book has an author and a
-- publication date, and carrying a column called "preacher" on a theological
-- paper would make every reader of this schema wonder which one was wrong.
-- Renamed rather than added beside, so there is one answer rather than two
-- columns that can disagree.
ALTER TABLE "sermons" RENAME COLUMN "preacher" TO "author";
ALTER TABLE "sermons" RENAME COLUMN "preachedOn" TO "publishedOn";

ALTER TABLE "sermons" ADD COLUMN "kind" "KnowledgeDocumentKind" NOT NULL DEFAULT 'SERMON';
-- Pages, where the format has them. Null for audio and for pasted text, which
-- have no page a citation could name.
ALTER TABLE "sermons" ADD COLUMN "pageCount" INTEGER;
-- BCP 47, e.g. 'en', 'es', 'pt-BR'. Null means nobody has said.
ALTER TABLE "sermons" ADD COLUMN "language" VARCHAR(16);
-- Subject tags, as a JSON array of strings. Json rather than a join table
-- because nothing queries across documents by topic yet; when something does,
-- that is a table and a migration, not a reason to build one now.
ALTER TABLE "sermons" ADD COLUMN "topics" JSONB;

-- A passage cites a page where the document has pages and a timestamp where it
-- has a recording. Both are nullable and at most one is ever set.
ALTER TABLE "sermon_chunks" ADD COLUMN "pageNumber" INTEGER;

ALTER TABLE "sermons" ADD CONSTRAINT "sermons_pageCount_positive" CHECK ("pageCount" IS NULL OR "pageCount" > 0);
ALTER TABLE "sermon_chunks" ADD CONSTRAINT "sermon_chunks_pageNumber_positive" CHECK ("pageNumber" IS NULL OR "pageNumber" > 0);

-- A passage cannot be both at a page and at a timestamp: it came from one
-- document, which is either paginated or recorded. A row carrying both would
-- make a citation ambiguous at the point a member is told where to look.
ALTER TABLE "sermon_chunks" ADD CONSTRAINT "sermon_chunks_one_locator" CHECK (
  "pageNumber" IS NULL OR "startsAtSeconds" IS NULL
);

-- CreateIndex
CREATE INDEX "sermons_ownerId_kind_idx" ON "sermons"("ownerId", "kind");

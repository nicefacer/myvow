-- sermons becomes knowledge_documents; sermon_chunks becomes document_chunks.
--
-- A rename, carried out as a rename: the data stays where it is, and every
-- index, constraint and trigger is renamed with it so none of them keeps a
-- name that lies about what it protects. A constraint called
-- sermon_chunks_one_locator on a table of book pages is the kind of thing
-- that makes the next reader doubt the schema rather than the name.
--
-- What is deliberately NOT renamed:
--
--   sermon_jobs and sermon_attestations. Attestation becomes
--   DocumentRightsGrant in Task 10, which rewrites it rather than renames it,
--   and renaming it twice would churn the same rows for nothing. The jobs
--   table is the sermon pipeline's own queue; it will follow when the
--   pipeline does. Their foreign keys follow the renamed table automatically.
--
--   The word "sermon" wherever it is still correct: the grounding a member
--   reads, the sermon-structure rule in the chunker, the attestation's terms
--   about preaching, and the church's own upload panel. A library holds books
--   now, but a sermon is still a sermon, and renaming those would make the
--   product speak less precisely rather than more.

ALTER TABLE "sermons" RENAME TO "knowledge_documents";
ALTER TABLE "sermon_chunks" RENAME TO "document_chunks";

-- The chunk's parent is a document now, not a sermon.
ALTER TABLE "document_chunks" RENAME COLUMN "sermonId" TO "documentId";

-- Constraints and indexes, each named for what it now guards.
ALTER TABLE "knowledge_documents" RENAME CONSTRAINT "sermons_pkey" TO "knowledge_documents_pkey";
ALTER TABLE "knowledge_documents" RENAME CONSTRAINT "sermons_churchId_fkey" TO "knowledge_documents_churchId_fkey";
ALTER TABLE "knowledge_documents" RENAME CONSTRAINT "sermons_ownerId_fkey" TO "knowledge_documents_ownerId_fkey";
ALTER TABLE "knowledge_documents" RENAME CONSTRAINT "sermons_pageCount_positive" TO "knowledge_documents_pageCount_positive";
ALTER INDEX "sermons_churchId_status_idx" RENAME TO "knowledge_documents_churchId_status_idx";
ALTER INDEX "sermons_ownerId_status_idx" RENAME TO "knowledge_documents_ownerId_status_idx";
ALTER INDEX "sermons_ownerId_kind_idx" RENAME TO "knowledge_documents_ownerId_kind_idx";

ALTER TABLE "document_chunks" RENAME CONSTRAINT "sermon_chunks_pkey" TO "document_chunks_pkey";
ALTER TABLE "document_chunks" RENAME CONSTRAINT "sermon_chunks_sermonId_fkey" TO "document_chunks_documentId_fkey";
ALTER TABLE "document_chunks" RENAME CONSTRAINT "sermon_chunks_ownerId_fkey" TO "document_chunks_ownerId_fkey";
ALTER TABLE "document_chunks" RENAME CONSTRAINT "sermon_chunks_one_locator" TO "document_chunks_one_locator";
ALTER TABLE "document_chunks" RENAME CONSTRAINT "sermon_chunks_pageNumber_positive" TO "document_chunks_pageNumber_positive";
ALTER TABLE "document_chunks" RENAME CONSTRAINT "sermon_chunks_scriptureFindingCount_nonneg" TO "document_chunks_scriptureFindingCount_nonneg";
ALTER INDEX "sermon_chunks_sermonId_ordinal_key" RENAME TO "document_chunks_documentId_ordinal_key";
ALTER INDEX "sermon_chunks_churchId_idx" RENAME TO "document_chunks_churchId_idx";
ALTER INDEX "sermon_chunks_ownerId_idx" RENAME TO "document_chunks_ownerId_idx";
ALTER INDEX "sermon_chunks_scriptureCheckRevision_idx" RENAME TO "document_chunks_scriptureCheckRevision_idx";
ALTER INDEX "sermon_chunks_embedding_idx" RENAME TO "document_chunks_embedding_idx";

-- The owner-derivation trigger from 20261117140000, rebuilt against the new
-- names. A trigger function's body is stored as text, so the rename above
-- leaves it referring to tables that no longer exist: it has to be replaced,
-- not renamed, or the first chunk written after this migration fails.
DROP TRIGGER IF EXISTS "sermon_chunks_owner_derived" ON "document_chunks";
DROP FUNCTION IF EXISTS "sermon_chunk_owner_from_sermon"();

CREATE OR REPLACE FUNCTION "document_chunk_owner_from_document"() RETURNS TRIGGER AS $$
DECLARE
  document_owner UUID;
  owner_was_set BOOLEAN;
BEGIN
  SELECT d."ownerId" INTO document_owner
  FROM "knowledge_documents" d WHERE d."id" = NEW."documentId";

  IF document_owner IS NULL THEN
    RAISE EXCEPTION 'document % has no ownerId; refusing to write a chunk with no owner', NEW."documentId";
  END IF;

  owner_was_set := NEW."ownerId" IS NOT NULL
    AND (TG_OP = 'INSERT' OR NEW."ownerId" IS DISTINCT FROM OLD."ownerId");

  IF owner_was_set AND NEW."ownerId" <> document_owner THEN
    RAISE EXCEPTION
      'chunk ownerId % does not match document % owner %',
      NEW."ownerId", NEW."documentId", document_owner;
  END IF;

  NEW."ownerId" := document_owner;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "document_chunks_owner_derived"
BEFORE INSERT OR UPDATE OF "documentId", "ownerId" ON "document_chunks"
FOR EACH ROW EXECUTE FUNCTION "document_chunk_owner_from_document"();

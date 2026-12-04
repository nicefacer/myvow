-- Rights that expire, and review before anything is indexed.
--
-- sermon_attestations becomes document_rights_grants: the same rows, carried
-- forward, with the fields a rights record needs beyond "somebody ticked a
-- box". The evidence already stored -- the exact wording, its hash, the
-- version, who agreed and from where -- is what makes it evidence rather than
-- an assertion, and none of it changes.
--
-- Two independent gates gard indexing from here on:
--
--   1. The uploader's grant permits AI processing, and is neither withdrawn
--      nor expired.
--   2. An administrator has approved the document.
--
-- Both are enforced by a trigger on the chunk table rather than at a write
-- path, for the reason the owner-derivation trigger exists: the app is not
-- the only writer. azure_functions/sermon_ingestion inserts passages directly
-- with its own role, and a rule living in TypeScript would not apply to it.
-- A second upload route added later gets the same treatment without having to
-- know these rules exist.

-- CreateEnum
CREATE TYPE "KnowledgeReviewStatus" AS ENUM (
  'PENDING_REVIEW',
  'APPROVED',
  'REJECTED',
  'CHANGES_REQUESTED'
);

ALTER TABLE "sermon_attestations" RENAME TO "document_rights_grants";
ALTER TABLE "document_rights_grants" RENAME COLUMN "sermonId" TO "documentId";
ALTER TABLE "document_rights_grants" RENAME COLUMN "attestedByUserId" TO "grantedByUserId";
ALTER TABLE "document_rights_grants" RENAME COLUMN "termsHash" TO "termsSha256";
ALTER TABLE "document_rights_grants" RENAME COLUMN "attestedAt" TO "agreedAt";
ALTER TABLE "document_rights_grants" RENAME COLUMN "ipAddress" TO "agreedIp";
ALTER TABLE "document_rights_grants" RENAME COLUMN "userAgent" TO "agreedUserAgent";

ALTER TABLE "document_rights_grants" RENAME CONSTRAINT "sermon_attestations_pkey" TO "document_rights_grants_pkey";
ALTER TABLE "document_rights_grants" RENAME CONSTRAINT "sermon_attestations_sermonId_fkey" TO "document_rights_grants_documentId_fkey";
ALTER INDEX "sermon_attestations_sermonId_key" RENAME TO "document_rights_grants_documentId_key";

-- Nullable: an attestation agreed before this migration recorded no rights
-- holder, and inventing one would be a claim nobody made.
ALTER TABLE "document_rights_grants" ADD COLUMN "rightsHolder" VARCHAR(200);
ALTER TABLE "document_rights_grants" ADD COLUMN "permittedUses" VARCHAR(500);

-- The gate. Existing rows were agreed under terms that described indexing and
-- quoting, so true is what they actually permitted; new rows get it from the
-- uploader explicitly.
ALTER TABLE "document_rights_grants" ADD COLUMN "aiProcessingPermitted" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "document_rights_grants" ADD COLUMN "commercialUsePermitted" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "document_rights_grants" ADD COLUMN "attributionRequired" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "document_rights_grants" ADD COLUMN "expiresAt" TIMESTAMPTZ(6);
ALTER TABLE "document_rights_grants" ADD COLUMN "withdrawnAt" TIMESTAMPTZ(6);
ALTER TABLE "document_rights_grants" ADD COLUMN "withdrawnReason" VARCHAR(500);

CREATE INDEX "document_rights_grants_expiresAt_idx" ON "document_rights_grants"("expiresAt");
CREATE INDEX "document_rights_grants_withdrawnAt_idx" ON "document_rights_grants"("withdrawnAt");

-- Review, on the document itself.
ALTER TABLE "knowledge_documents" ADD COLUMN "reviewStatus" "KnowledgeReviewStatus" NOT NULL DEFAULT 'PENDING_REVIEW';
ALTER TABLE "knowledge_documents" ADD COLUMN "reviewedByUserId" TEXT;
ALTER TABLE "knowledge_documents" ADD COLUMN "reviewedAt" TIMESTAMPTZ(6);
ALTER TABLE "knowledge_documents" ADD COLUMN "reviewNote" VARCHAR(500);

-- Everything already uploaded was already live and searchable. Leaving it
-- PENDING_REVIEW would un-index every church's existing library the moment
-- this deployed, which is a far worse failure than a queue nobody has worked
-- through yet.
UPDATE "knowledge_documents" SET "reviewStatus" = 'APPROVED', "reviewedAt" = now(),
  "reviewNote" = 'Approved automatically: uploaded before review existed.';

CREATE INDEX "knowledge_documents_ownerId_reviewStatus_idx" ON "knowledge_documents"("ownerId", "reviewStatus");

-- A rejection needs a reason. Telling an uploader no without saying why is
-- the only part of review that teaches anybody anything.
ALTER TABLE "knowledge_documents" ADD CONSTRAINT "knowledge_documents_rejection_has_reason" CHECK (
  "reviewStatus" NOT IN ('REJECTED', 'CHANGES_REQUESTED') OR "reviewNote" IS NOT NULL
);

-- Nothing is indexed without both gates.
CREATE OR REPLACE FUNCTION "document_chunk_indexing_permitted"() RETURNS TRIGGER AS $$
DECLARE
  review "KnowledgeReviewStatus";
  ai_ok BOOLEAN;
  withdrawn TIMESTAMPTZ;
  expires TIMESTAMPTZ;
  has_grant BOOLEAN;
BEGIN
  SELECT d."reviewStatus" INTO review
  FROM "knowledge_documents" d WHERE d."id" = NEW."documentId";

  IF review IS NULL THEN
    RAISE EXCEPTION 'document % does not exist; refusing to index a passage for it', NEW."documentId";
  END IF;

  IF review <> 'APPROVED' THEN
    RAISE EXCEPTION
      'document % is % and may not be indexed', NEW."documentId", review;
  END IF;

  SELECT true, g."aiProcessingPermitted", g."withdrawnAt", g."expiresAt"
  INTO has_grant, ai_ok, withdrawn, expires
  FROM "document_rights_grants" g WHERE g."documentId" = NEW."documentId";

  IF has_grant IS NULL THEN
    RAISE EXCEPTION 'document % has no rights grant; refusing to index it', NEW."documentId";
  END IF;

  IF NOT ai_ok THEN
    RAISE EXCEPTION 'the rights grant for document % does not permit AI processing', NEW."documentId";
  END IF;

  IF withdrawn IS NOT NULL THEN
    RAISE EXCEPTION 'the rights grant for document % was withdrawn', NEW."documentId";
  END IF;

  IF expires IS NOT NULL AND expires <= now() THEN
    RAISE EXCEPTION 'the rights grant for document % expired', NEW."documentId";
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "document_chunks_indexing_permitted"
BEFORE INSERT ON "document_chunks"
FOR EACH ROW EXECUTE FUNCTION "document_chunk_indexing_permitted"();

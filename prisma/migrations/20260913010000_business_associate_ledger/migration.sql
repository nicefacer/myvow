-- A ledger for business associate agreements.
--
-- clinical_extensions."baaSignedAt" is a bare timestamp. It records that
-- something happened on a date and nothing about what was agreed, by whom, or
-- to which text -- which is the one thing a regulator asks for when a business
-- associate relationship is questioned. This table is that record, and the
-- timestamp becomes derived from it.
--
-- The diff prisma generated for this migration also emitted
-- `DROP INDEX "sermon_chunks_embedding_idx";`. It was removed by hand: that is
-- a pgvector index, invisible to schema.prisma, so every diff proposes
-- dropping it. Leaving the line in would drop a real index on deploy.

-- CreateTable
CREATE TABLE "business_associate_agreements" (
    "id" UUID NOT NULL,
    "counselorId" UUID,
    "churchId" UUID,
    "disclosureDocumentId" UUID NOT NULL,
    "agreementContentHash" VARCHAR(64) NOT NULL,
    "signerName" VARCHAR(150) NOT NULL,
    "signerTitle" VARCHAR(150) NOT NULL,
    "signerEmail" VARCHAR(200) NOT NULL,
    "signedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ipAddress" VARCHAR(45),
    "userAgent" VARCHAR(300),
    "revokedAt" TIMESTAMPTZ(6),

    CONSTRAINT "business_associate_agreements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "business_associate_agreements_counselorId_signedAt_idx" ON "business_associate_agreements"("counselorId", "signedAt");

-- CreateIndex
CREATE INDEX "business_associate_agreements_churchId_signedAt_idx" ON "business_associate_agreements"("churchId", "signedAt");

-- AddForeignKey
ALTER TABLE "business_associate_agreements" ADD CONSTRAINT "business_associate_agreements_counselorId_fkey" FOREIGN KEY ("counselorId") REFERENCES "counselors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_associate_agreements" ADD CONSTRAINT "business_associate_agreements_churchId_fkey" FOREIGN KEY ("churchId") REFERENCES "churches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_associate_agreements" ADD CONSTRAINT "business_associate_agreements_disclosureDocumentId_fkey" FOREIGN KEY ("disclosureDocumentId") REFERENCES "disclosure_documents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Exactly one counterparty. A row with both would make it ambiguous who is
-- bound; a row with neither binds nobody at all.
ALTER TABLE "business_associate_agreements"
  ADD CONSTRAINT "business_associate_agreements_one_counterparty"
  CHECK (num_nonnulls("counselorId", "churchId") = 1);

-- One live agreement per counterparty per document. Without this a
-- double-submit writes two signatures into a table nobody can clean up.
CREATE UNIQUE INDEX "business_associate_agreements_live_counselor"
  ON "business_associate_agreements" ("counselorId", "disclosureDocumentId")
  WHERE "revokedAt" IS NULL AND "counselorId" IS NOT NULL;

CREATE UNIQUE INDEX "business_associate_agreements_live_church"
  ON "business_associate_agreements" ("churchId", "disclosureDocumentId")
  WHERE "revokedAt" IS NULL AND "churchId" IS NOT NULL;

-- Append-only, with one exception: revoking. Everything else about a signature
-- is frozen, because evidence that can be edited is not evidence.
--
-- The ROW(...) comparison below names every column of this table except
-- "revokedAt", which is the column under change. Anything it failed to name
-- could be rewritten freely under cover of a revocation, so a future
-- ALTER TABLE that adds a column must add it here too.
CREATE OR REPLACE FUNCTION reject_baa_mutation() RETURNS TRIGGER AS $fn$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'business_associate_agreements is append-only (attempted DELETE)';
  END IF;
  IF NEW."revokedAt" IS NOT NULL AND OLD."revokedAt" IS NULL
     AND ROW(NEW."id", NEW."counselorId", NEW."churchId", NEW."disclosureDocumentId",
             NEW."agreementContentHash", NEW."signerName", NEW."signerTitle",
             NEW."signerEmail", NEW."signedAt", NEW."ipAddress", NEW."userAgent")
       IS NOT DISTINCT FROM
         ROW(OLD."id", OLD."counselorId", OLD."churchId", OLD."disclosureDocumentId",
             OLD."agreementContentHash", OLD."signerName", OLD."signerTitle",
             OLD."signerEmail", OLD."signedAt", OLD."ipAddress", OLD."userAgent")
  THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'business_associate_agreements only admits revocation (attempted %)', TG_OP;
END;
$fn$ LANGUAGE plpgsql;

CREATE TRIGGER business_associate_agreements_immutable
  BEFORE UPDATE OR DELETE ON "business_associate_agreements"
  FOR EACH ROW EXECUTE FUNCTION reject_baa_mutation();

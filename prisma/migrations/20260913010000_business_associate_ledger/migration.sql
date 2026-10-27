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

-- A revocation cannot predate the signature. "The agreement ended before it
-- began" is not a state any real relationship can reach, and a retention
-- dispute is exactly where such a row would be read aloud.
ALTER TABLE "business_associate_agreements"
  ADD CONSTRAINT "business_associate_agreements_revoked_after_signed"
  CHECK ("revokedAt" IS NULL OR "revokedAt" >= "signedAt");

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
-- One exception to what may be CHANGED, which is not the same as one exception
-- overall: FOR EACH ROW meant a TRUNCATE was never offered to this guard, and
-- emptying the table is not a change to any row.
-- 20261027214040_remaining_append_only_logs_refuse_truncate refuses it, through
-- a function of its own rather than this one -- the row comparison below has no
-- NEW or OLD to read in a statement-level trigger, and that migration says what
-- reusing it anyway would have reported instead.
--
-- The comparison below subtracts "revokedAt" -- the one column under change --
-- from a jsonb image of the whole row, rather than listing the columns that
-- must stay put. A list would be a silent-failure construction: an
-- ALTER TABLE ... ADD COLUMN that forgot to update this function would leave
-- the new column freely rewritable under cover of a revocation, with nothing
-- to catch it. db:check diffs migrations against schema.prisma and cannot see
-- inside a trigger body, and no existing test would fail, because every
-- assertion names a column the list already covers.
--
-- Subtracting instead means a column added later is frozen by default and has
-- to be deliberately exempted -- the right default for a ledger. jsonb is a
-- faithful stand-in here: a NULL column becomes JSON null and compares equal
-- to JSON null, matching IS NOT DISTINCT FROM, and key order is normalised, so
-- unlike a positional ROW(...) a column reorder cannot change the answer.
CREATE OR REPLACE FUNCTION reject_baa_mutation() RETURNS TRIGGER AS $fn$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'business_associate_agreements is append-only (attempted DELETE)';
  END IF;
  IF NEW."revokedAt" IS NOT NULL AND OLD."revokedAt" IS NULL
     AND (to_jsonb(NEW) - 'revokedAt') = (to_jsonb(OLD) - 'revokedAt')
  THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'business_associate_agreements only admits revocation (attempted %)', TG_OP;
END;
$fn$ LANGUAGE plpgsql;

CREATE TRIGGER business_associate_agreements_immutable
  BEFORE UPDATE OR DELETE ON "business_associate_agreements"
  FOR EACH ROW EXECUTE FUNCTION reject_baa_mutation();

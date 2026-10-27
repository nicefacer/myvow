-- The consent disclosure ledger.
--
-- The schema already separated clinical therapists from pastoral coaches and
-- froze the legal regime per session in providerTypeAtMatch. What was missing
-- was any record that the user was *told* what that regime means -- the gap
-- behind "user believed the conversation was privileged, the coach was a
-- mandated reporter, and a court subpoenaed the transcript".
--
-- counseling_sessions.consentId is added NOT NULL with no default, which is
-- only valid while the table is empty. Nothing in the application creates a
-- session yet, so the gate goes in before any unconsented session can exist:
-- no backfill, no legacy exposure. The guard below fails loudly rather than
-- corrupting a populated table if that ever stops being true.

DO $guard$
BEGIN
  IF EXISTS (SELECT 1 FROM counseling_sessions LIMIT 1) THEN
    RAISE EXCEPTION 'counseling_sessions is not empty; consentId cannot be added NOT NULL without a backfill strategy';
  END IF;
END
$guard$;

-- AlterTable
ALTER TABLE "counseling_sessions" ADD COLUMN     "consentId" UUID NOT NULL;

-- CreateTable
CREATE TABLE "disclosure_documents" (
    "id" UUID NOT NULL,
    "providerType" "ProviderType" NOT NULL,
    "version" INTEGER NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "bodyMarkdown" TEXT NOT NULL,
    "contentHash" VARCHAR(64) NOT NULL,
    "effectiveFrom" TIMESTAMPTZ(6) NOT NULL,
    "retiredAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "disclosure_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "engagement_consents" (
    "id" UUID NOT NULL,
    "subjectId" UUID NOT NULL,
    "counselorId" UUID NOT NULL,
    "disclosureDocumentId" UUID NOT NULL,
    "disclosureContentHash" VARCHAR(64) NOT NULL,
    "providerTypeAtConsent" "ProviderType" NOT NULL,
    "acknowledgedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ipAddress" VARCHAR(45),
    "userAgent" VARCHAR(300),

    CONSTRAINT "engagement_consents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "disclosure_documents_providerType_retiredAt_idx" ON "disclosure_documents"("providerType", "retiredAt");

-- CreateIndex
CREATE UNIQUE INDEX "disclosure_documents_providerType_version_key" ON "disclosure_documents"("providerType", "version");

-- CreateIndex
CREATE INDEX "engagement_consents_subjectId_acknowledgedAt_idx" ON "engagement_consents"("subjectId", "acknowledgedAt");

-- CreateIndex
CREATE INDEX "engagement_consents_counselorId_idx" ON "engagement_consents"("counselorId");

-- CreateIndex
CREATE UNIQUE INDEX "counseling_sessions_consentId_key" ON "counseling_sessions"("consentId");

-- AddForeignKey
ALTER TABLE "counseling_sessions" ADD CONSTRAINT "counseling_sessions_consentId_fkey" FOREIGN KEY ("consentId") REFERENCES "engagement_consents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "engagement_consents" ADD CONSTRAINT "engagement_consents_counselorId_fkey" FOREIGN KEY ("counselorId") REFERENCES "counselors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "engagement_consents" ADD CONSTRAINT "engagement_consents_disclosureDocumentId_fkey" FOREIGN KEY ("disclosureDocumentId") REFERENCES "disclosure_documents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Append-only enforcement. Evidence that can be edited is not evidence, so
-- this is a database guarantee rather than an application convention. The
-- escrow audit trail will reuse the same pattern.
--
-- FOR EACH ROW, so this guard was never offered a TRUNCATE and one statement
-- emptied the ledger past it. Refused since
-- 20261027214040_remaining_append_only_logs_refuse_truncate, which added a
-- statement-level guard here and to the four other tables that copied this
-- pattern.
CREATE OR REPLACE FUNCTION reject_consent_mutation() RETURNS TRIGGER AS $fn$
BEGIN
  RAISE EXCEPTION 'engagement_consents is append-only (attempted %)', TG_OP;
END;
$fn$ LANGUAGE plpgsql;

CREATE TRIGGER engagement_consents_immutable
  BEFORE UPDATE OR DELETE ON engagement_consents
  FOR EACH ROW EXECUTE FUNCTION reject_consent_mutation();

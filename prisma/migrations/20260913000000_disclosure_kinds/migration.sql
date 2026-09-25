CREATE TYPE "DisclosureKind" AS ENUM ('ENGAGEMENT', 'NOTICE_OF_PRIVACY_PRACTICES', 'BUSINESS_ASSOCIATE_AGREEMENT');

ALTER TABLE "disclosure_documents" ADD COLUMN "kind" "DisclosureKind" NOT NULL DEFAULT 'ENGAGEMENT';
ALTER TABLE "engagement_consents" ADD COLUMN "disclosureKind" "DisclosureKind" NOT NULL DEFAULT 'ENGAGEMENT';

DROP INDEX "disclosure_documents_providerType_version_key";
CREATE UNIQUE INDEX "disclosure_documents_providerType_kind_version_key"
  ON "disclosure_documents"("providerType", "kind", "version");

DROP INDEX "disclosure_documents_providerType_retiredAt_idx";
CREATE INDEX "disclosure_documents_providerType_kind_retiredAt_idx"
  ON "disclosure_documents"("providerType", "kind", "retiredAt");

-- The old constraint keyed the counselor requirement on provider type alone:
-- AI_COMPANION may have no counselor, the two human types must. An NPP
-- acknowledgement is CLINICAL_THERAPIST with no counselor -- it is the member
-- reading a notice, not entering an engagement -- so under the old rule it
-- could not be written at all. Key the requirement on the kind instead, and
-- keep the old rule intact for the engagements it was written for.
ALTER TABLE "engagement_consents"
  DROP CONSTRAINT "engagement_consents_counselor_matches_provider_type";

ALTER TABLE "engagement_consents"
  ADD CONSTRAINT "engagement_consents_counselor_matches_provider_type"
  CHECK (
    ("disclosureKind" <> 'ENGAGEMENT' AND "counselorId" IS NULL)
    OR ("disclosureKind" = 'ENGAGEMENT' AND "providerTypeAtConsent" = 'AI_COMPANION' AND "counselorId" IS NULL)
    OR ("disclosureKind" = 'ENGAGEMENT' AND "providerTypeAtConsent" <> 'AI_COMPANION' AND "counselorId" IS NOT NULL)
  );

-- One acknowledgement per subject per non-engagement document, for the same
-- reason the AI companion has one: the gate must be idempotent, because a
-- double-submit cannot be cleaned up out of an append-only table.
CREATE UNIQUE INDEX "engagement_consents_one_per_subject_notice"
  ON "engagement_consents" ("subjectId", "disclosureDocumentId")
  WHERE "disclosureKind" <> 'ENGAGEMENT';

-- AI companion consent reuses the engagement ledger, so counselorId has to
-- admit null -- but only for the AI. A nullable column with no constraint
-- would let a human engagement be recorded with no provider, which is exactly
-- the evidence gap this table exists to close.
ALTER TABLE "engagement_consents" ALTER COLUMN "counselorId" DROP NOT NULL;

ALTER TABLE "engagement_consents"
  ADD CONSTRAINT "engagement_consents_counselor_matches_provider_type"
  CHECK (
    ("providerTypeAtConsent" = 'AI_COMPANION' AND "counselorId" IS NULL)
    OR ("providerTypeAtConsent" <> 'AI_COMPANION' AND "counselorId" IS NOT NULL)
  );

-- One acknowledgement per subject per AI disclosure version. Makes the gate
-- idempotent: a double-submit cannot write two rows into an append-only table
-- that nobody can clean up afterwards. Seeding a v2 creates a new document id,
-- so re-acknowledgement is still required when the text changes.
CREATE UNIQUE INDEX "engagement_consents_ai_one_per_subject_doc"
  ON "engagement_consents" ("subjectId", "disclosureDocumentId")
  WHERE "providerTypeAtConsent" = 'AI_COMPANION';

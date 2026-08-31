-- Seal safety_events.triggerMessage.
--
-- The PHI cutover in 20260831140000 sealed ai_chat_messages and missed this
-- table, leaving the single most sensitive sentence a user types -- the one
-- that trips the crisis pipeline -- in cleartext, joined to a user id.
--
-- Two-phase, matching the ai_chat_messages cutover: columns are added
-- nullable, scripts/backfill-safety-events.ts seals what is already there, and
-- triggerMessage plus userId are dropped in a later migration once every
-- reader is cut over.
-- AlterTable
ALTER TABLE "safety_events" ADD COLUMN     "encryptedTriggerMessage" BYTEA,
ADD COLUMN     "keyVersion" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "subjectId" UUID,
ALTER COLUMN "triggerMessage" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "safety_events_subjectId_createdAt_idx" ON "safety_events"("subjectId", "createdAt");


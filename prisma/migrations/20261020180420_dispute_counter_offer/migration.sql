-- The party-to-party stage of a dispute (decision D10, amendments M4 and M6).
--
-- Until now a claim went straight from the seller's reply to an administrator's
-- desk. The owner's rule is that the buyer settles with the seller first and a
-- named human is the escalation, so the seller's reply can now carry a
-- COUNTER-OFFER and the buyer gets their own symmetric 48 hours to accept or
-- reject it. An acceptance ends the claim with no staff involvement at all.
--
-- AWAITING_CLIENT is as OPEN as AWAITING_COUNSELOR: the money stays frozen
-- while the buyer decides, and a chargeback MyVow wins must not return the
-- escrow to its release path underneath a live claim. Every reader of the open
-- set has to include it -- see OPEN_CLAIM_STATUSES in src/lib/escrow/claims.ts.
--
-- Columns on an existing model, all nullable, so there is nothing to backfill:
-- a claim filed before this has no counter-offer and was never waiting on one.

-- CreateEnum
CREATE TYPE "DisputeSettledBy" AS ENUM ('PARTIES', 'ADMIN');

-- AlterEnum
ALTER TYPE "DisputeStatus" ADD VALUE 'AWAITING_CLIENT';

-- DropIndex

-- AlterTable
ALTER TABLE "dispute_claims" ADD COLUMN     "clientDecisionDueAt" TIMESTAMPTZ(6),
ADD COLUMN     "counterOfferAt" TIMESTAMPTZ(6),
ADD COLUMN     "counterOfferBps" INTEGER,
ADD COLUMN     "settledBy" "DisputeSettledBy";

-- CreateIndex
CREATE INDEX "dispute_claims_status_counselorReplyDueAt_idx" ON "dispute_claims"("status", "counselorReplyDueAt");

-- CreateIndex
CREATE INDEX "dispute_claims_status_clientDecisionDueAt_idx" ON "dispute_claims"("status", "clientDecisionDueAt");

-- Hand-written: the counter-offer is money, so the storage bounds it the way
-- refund_requests bounds its own figure. Every writer validates it against the
-- policy band as well (src/lib/money/refund-band.ts), which is narrower than
-- this; 0 and 10000 are legal here because the two outcomes outside the band
-- are legal settlements.
ALTER TABLE "dispute_claims"
  ADD CONSTRAINT "dispute_claims_counter_offer_range"
  CHECK ("counterOfferBps" IS NULL OR ("counterOfferBps" >= 0 AND "counterOfferBps" <= 10000));

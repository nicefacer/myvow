-- The chargeback freeze, recorded on the escrow row.
--
-- A card dispute that takes the money while a counseling escrow is still
-- MyVow's to pay out freezes it at DISPUTED with autoReleaseAt cleared. Until
-- now that left nothing on the row: DISPUTED is also what a client's own claim
-- sets, so neither an administrator nor the card network's later outcome could
-- tell a frozen escrow from a claimed one.
--
-- Three nullable columns on an existing model, so nothing to classify for
-- residency and no backfill: every existing row is correctly NULL.
ALTER TABLE "escrow_transactions" ADD COLUMN     "chargebackAt" TIMESTAMPTZ(6),
ADD COLUMN     "chargebackDisputeId" VARCHAR(100),
ADD COLUMN     "chargebackFrozenAutoReleaseAt" TIMESTAMPTZ(6);

-- The network's outcome arrives knowing only the dispute.
CREATE INDEX "escrow_transactions_chargebackDisputeId_idx" ON "escrow_transactions"("chargebackDisputeId");

-- Part of a coach order can be refunded (plan task B4, amendment M1).
--
-- The band settles attended work at 30% to 80%, and a gig is attended work, so
-- an order has to survive a refund of part of itself: the coach keeps a share
-- and the order stays payable for it. This column is what the release reads --
-- productPayoutCents reduces the coach's share in the same proportion the
-- buyer was refunded.
--
-- Defaults to 0, so every existing order is unrefunded and pays exactly as it
-- did before. Nothing to backfill.

-- DropIndex

-- AlterTable
ALTER TABLE "coach_product_orders" ADD COLUMN     "refundedBps" INTEGER NOT NULL DEFAULT 0;


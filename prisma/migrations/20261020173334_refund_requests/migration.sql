-- The refund queue (decision D5, amendment M5).
--
-- A refund agreed between a buyer and a seller, or decided by a named human,
-- has to wait somewhere until the Friday it is sent, and the Friday run needs
-- one ordered list of everything due across all four surfaces. This table is
-- both. It is NOT a ledger: the seller's side of a refund is a ledger entry
-- written when the money actually moves.
--
-- One new model to classify for residency (REGIONAL: a row names a buyer and a
-- seller), no backfill, and nothing reads the table until the queue code
-- lands.

-- CreateEnum
CREATE TYPE "RefundSurface" AS ENUM ('ESCROW', 'SHOP_ITEM', 'COURSE_SALE', 'COACH_ORDER');

-- CreateEnum
CREATE TYPE "RefundRequestStatus" AS ENUM ('AGREED', 'QUEUED', 'SENT', 'FAILED', 'CANCELLED');

-- DropIndex

-- CreateTable
CREATE TABLE "refund_requests" (
    "id" UUID NOT NULL,
    "surface" "RefundSurface" NOT NULL,
    "surfaceId" VARCHAR(64) NOT NULL,
    "buyerUserId" VARCHAR(64) NOT NULL,
    "sellerUserId" VARCHAR(64),
    "refundBps" INTEGER NOT NULL,
    "refundCents" INTEGER NOT NULL,
    "retainedFeeCents" INTEGER NOT NULL DEFAULT 0,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
    "status" "RefundRequestStatus" NOT NULL DEFAULT 'AGREED',
    "agreedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dueRunAt" TIMESTAMPTZ(6) NOT NULL,
    "disputeClaimId" UUID,
    "gatewayRefundRef" VARCHAR(255),
    "failureReason" VARCHAR(300),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "sentAt" TIMESTAMPTZ(6),
    "cancelledByUserId" VARCHAR(64),
    "cancelledAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "refund_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "refund_requests_status_dueRunAt_idx" ON "refund_requests"("status", "dueRunAt");

-- CreateIndex
CREATE INDEX "refund_requests_buyerUserId_createdAt_idx" ON "refund_requests"("buyerUserId", "createdAt");

-- CreateIndex
CREATE INDEX "refund_requests_sellerUserId_createdAt_idx" ON "refund_requests"("sellerUserId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "refund_requests_surface_surfaceId_disputeClaimId_key" ON "refund_requests"("surface", "surfaceId", "disputeClaimId");

-- Hand-written, because Prisma cannot express either of these.
--
-- 1. A PARTIAL unique index for the no-claim case. Postgres treats NULLs as
--    distinct, so the unique index above does not stop two rows with a NULL
--    disputeClaimId for the same purchase -- which is exactly the shape of a
--    replayed self-service digital refund, the one path with no claim behind
--    it. Without this, a double-clicked refund button queues the money twice.
CREATE UNIQUE INDEX "refund_requests_surface_surfaceId_unclaimed_key"
  ON "refund_requests"("surface", "surfaceId")
  WHERE "disputeClaimId" IS NULL;

-- 2. Money bounds at the storage layer. Every writer validates these, and the
--    database says so too: a refund outside 0-10000 bps or a negative amount
--    is a bug that must not be able to reach a row, because a row is what the
--    Friday run pays from.
ALTER TABLE "refund_requests"
  ADD CONSTRAINT "refund_requests_bps_range" CHECK ("refundBps" >= 0 AND "refundBps" <= 10000),
  ADD CONSTRAINT "refund_requests_amounts_nonnegative" CHECK ("refundCents" >= 0 AND "retainedFeeCents" >= 0),
  ADD CONSTRAINT "refund_requests_attempts_nonnegative" CHECK ("attempts" >= 0);

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ShopPayoutStatus" ADD VALUE 'VERIFIED';
ALTER TYPE "ShopPayoutStatus" ADD VALUE 'AUTHORISED';
ALTER TYPE "ShopPayoutStatus" ADD VALUE 'REJECTED';

-- AlterTable
ALTER TABLE "shop_payouts" ADD COLUMN     "authorisedAt" TIMESTAMPTZ(6),
ADD COLUMN     "authorisedByUserId" TEXT,
ADD COLUMN     "queuedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "rejectedAt" TIMESTAMPTZ(6),
ADD COLUMN     "rejectedByUserId" TEXT,
ADD COLUMN     "verificationFailureReason" VARCHAR(300),
ADD COLUMN     "verifiedAt" TIMESTAMPTZ(6);

-- CreateIndex
CREATE INDEX "shop_payouts_status_queuedAt_idx" ON "shop_payouts"("status", "queuedAt");


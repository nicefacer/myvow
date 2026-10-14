-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ShopLedgerKind" ADD VALUE 'SESSION_EARNING';
ALTER TYPE "ShopLedgerKind" ADD VALUE 'COURSE_EARNING';
ALTER TYPE "ShopLedgerKind" ADD VALUE 'SERVICE_EARNING';
ALTER TYPE "ShopLedgerKind" ADD VALUE 'EARNING_REVERSAL';

-- AlterTable
ALTER TABLE "shop_seller_ledger" ADD COLUMN     "sourceRef" VARCHAR(100);

-- CreateIndex
CREATE UNIQUE INDEX "shop_seller_ledger_sourceRef_kind_key" ON "shop_seller_ledger"("sourceRef", "kind");


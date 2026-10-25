-- AlterEnum
ALTER TYPE "ShopLedgerKind" ADD VALUE 'CHARGEBACK_REVERSAL';

-- AlterTable
ALTER TABLE "shop_seller_ledger" ADD COLUMN     "disputedSaleRef" VARCHAR(100);

-- CreateIndex
CREATE INDEX "shop_seller_ledger_disputedSaleRef_idx" ON "shop_seller_ledger"("disputedSaleRef");


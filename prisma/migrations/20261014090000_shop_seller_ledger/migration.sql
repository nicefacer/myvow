-- CreateEnum
CREATE TYPE "ShopLedgerKind" AS ENUM ('SALE', 'REFUND', 'WITHDRAWAL', 'WITHDRAWAL_RETURN');


-- AlterTable
ALTER TABLE "products" ADD COLUMN     "digitalMediaId" UUID;

-- CreateTable
CREATE TABLE "shop_seller_ledger" (
    "id" UUID NOT NULL,
    "sellerUserId" TEXT NOT NULL,
    "kind" "ShopLedgerKind" NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "orderItemId" TEXT,
    "payoutId" UUID,
    "availableAt" TIMESTAMPTZ(6) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shop_seller_ledger_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "shop_seller_ledger_sellerUserId_availableAt_idx" ON "shop_seller_ledger"("sellerUserId", "availableAt");

-- CreateIndex
CREATE UNIQUE INDEX "shop_seller_ledger_orderItemId_kind_key" ON "shop_seller_ledger"("orderItemId", "kind");

-- AddForeignKey
ALTER TABLE "shop_seller_ledger" ADD CONSTRAINT "shop_seller_ledger_sellerUserId_fkey" FOREIGN KEY ("sellerUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- The seller ledger is append-only: a balance is explained by its entries,
-- never edited. Corrections are new entries (REFUND, WITHDRAWAL_RETURN).
--
-- FOR EACH ROW, so a TRUNCATE was never offered to this guard: a balance could
-- not be edited, but every entry explaining it could be removed at once, which
-- leaves a seller's balance explained by nothing. Refused since
-- 20261027214040_remaining_append_only_logs_refuse_truncate.
CREATE OR REPLACE FUNCTION reject_shop_ledger_mutation() RETURNS TRIGGER AS $fn$
BEGIN
  RAISE EXCEPTION 'shop_seller_ledger is append-only (attempted %)', TG_OP;
END;
$fn$ LANGUAGE plpgsql;

CREATE TRIGGER shop_seller_ledger_immutable
  BEFORE UPDATE OR DELETE ON shop_seller_ledger
  FOR EACH ROW EXECUTE FUNCTION reject_shop_ledger_mutation();

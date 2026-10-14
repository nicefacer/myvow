-- CreateEnum
CREATE TYPE "WalletKind" AS ENUM ('FIAT', 'CRYPTO');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ShopLedgerKind" ADD VALUE 'ADMIN_DEBIT';
ALTER TYPE "ShopLedgerKind" ADD VALUE 'ADMIN_CREDIT';
ALTER TYPE "ShopLedgerKind" ADD VALUE 'PAYMENT';


-- AlterTable
ALTER TABLE "shop_seller_ledger" ADD COLUMN     "createdByUserId" TEXT,
ADD COLUMN     "note" VARCHAR(300),
ADD COLUMN     "walletKind" "WalletKind" NOT NULL DEFAULT 'FIAT';


-- CreateEnum
CREATE TYPE "ShopPayoutStatus" AS ENUM ('REQUESTED', 'PAID', 'FAILED');


-- CreateTable
CREATE TABLE "shop_payout_accounts" (
    "userId" TEXT NOT NULL,
    "stripeConnectAccountId" VARCHAR(255) NOT NULL,
    "payoutsEnabled" BOOLEAN NOT NULL DEFAULT false,
    "onboardedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "shop_payout_accounts_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "shop_payouts" (
    "id" UUID NOT NULL,
    "sellerUserId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "status" "ShopPayoutStatus" NOT NULL DEFAULT 'REQUESTED',
    "destinationAccountId" VARCHAR(255) NOT NULL,
    "stripeTransferId" VARCHAR(255),
    "failureReason" VARCHAR(300),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paidAt" TIMESTAMPTZ(6),

    CONSTRAINT "shop_payouts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "shop_payout_accounts_stripeConnectAccountId_key" ON "shop_payout_accounts"("stripeConnectAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "shop_payouts_stripeTransferId_key" ON "shop_payouts"("stripeTransferId");

-- CreateIndex
CREATE INDEX "shop_payouts_sellerUserId_createdAt_idx" ON "shop_payouts"("sellerUserId", "createdAt");

-- AddForeignKey
ALTER TABLE "shop_payout_accounts" ADD CONSTRAINT "shop_payout_accounts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_payouts" ADD CONSTRAINT "shop_payouts_sellerUserId_fkey" FOREIGN KEY ("sellerUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


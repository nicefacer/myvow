-- Session packages and monthly retainers.
--
-- Neither changes the escrow state machine, which is the whole point. A
-- package is N ordinary escrow rows sharing one charge; a retainer period is
-- one ordinary escrow whose completion timestamps are set to the period end,
-- so the existing auto-release and dispute rules apply untouched.
--
-- escrow_transactions.gatewaySourceRef exists because a child's own
-- gatewayPaymentRef is synthetic (`<realRef>#<index>`) to satisfy the unique
-- constraint, and a refund issued against that would not resolve at Stripe.
-- CreateEnum
CREATE TYPE "PackagePurchaseStatus" AS ENUM ('PENDING_PAYMENT', 'ACTIVE', 'FULLY_DRAWN', 'REFUNDED');

-- CreateEnum
CREATE TYPE "RetainerStatus" AS ENUM ('ACTIVE', 'CANCELED', 'PAST_DUE');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "PricingModel" ADD VALUE 'PACKAGE';
ALTER TYPE "PricingModel" ADD VALUE 'RETAINER';

-- AlterTable
ALTER TABLE "coach_services" ADD COLUMN     "packageSessionCount" INTEGER;

-- AlterTable
ALTER TABLE "escrow_transactions" ADD COLUMN     "gatewaySourceRef" VARCHAR(100),
ADD COLUMN     "packagePurchaseId" UUID,
ADD COLUMN     "packageSessionIndex" INTEGER,
ADD COLUMN     "retainerPeriodEnd" TIMESTAMPTZ(6),
ADD COLUMN     "retainerPeriodStart" TIMESTAMPTZ(6),
ADD COLUMN     "retainerSubscriptionId" UUID;

-- CreateTable
CREATE TABLE "package_purchases" (
    "id" UUID NOT NULL,
    "subjectId" UUID NOT NULL,
    "counselorId" UUID NOT NULL,
    "serviceId" TEXT NOT NULL,
    "sessionCount" INTEGER NOT NULL,
    "totalCents" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "gatewayPaymentRef" VARCHAR(100) NOT NULL,
    "status" "PackagePurchaseStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "package_purchases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "retainer_subscriptions" (
    "id" UUID NOT NULL,
    "subjectId" UUID NOT NULL,
    "counselorId" UUID NOT NULL,
    "serviceId" TEXT NOT NULL,
    "monthlyPriceCents" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "stripeSubscriptionId" VARCHAR(100) NOT NULL,
    "status" "RetainerStatus" NOT NULL DEFAULT 'ACTIVE',
    "currentPeriodStart" TIMESTAMPTZ(6),
    "currentPeriodEnd" TIMESTAMPTZ(6),
    "canceledAt" TIMESTAMPTZ(6),
    "cancelEffectiveAt" TIMESTAMPTZ(6),
    "consentTermsText" TEXT NOT NULL,
    "consentTermsHash" VARCHAR(64) NOT NULL,
    "consentedAt" TIMESTAMPTZ(6) NOT NULL,
    "consentIpAddress" VARCHAR(45),
    "consentUserAgent" VARCHAR(300),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "retainer_subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "package_purchases_gatewayPaymentRef_key" ON "package_purchases"("gatewayPaymentRef");

-- CreateIndex
CREATE INDEX "package_purchases_subjectId_status_idx" ON "package_purchases"("subjectId", "status");

-- CreateIndex
CREATE INDEX "package_purchases_counselorId_status_idx" ON "package_purchases"("counselorId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "retainer_subscriptions_stripeSubscriptionId_key" ON "retainer_subscriptions"("stripeSubscriptionId");

-- CreateIndex
CREATE INDEX "retainer_subscriptions_subjectId_status_idx" ON "retainer_subscriptions"("subjectId", "status");

-- CreateIndex
CREATE INDEX "retainer_subscriptions_counselorId_status_idx" ON "retainer_subscriptions"("counselorId", "status");

-- CreateIndex
CREATE INDEX "escrow_transactions_packagePurchaseId_packageSessionIndex_idx" ON "escrow_transactions"("packagePurchaseId", "packageSessionIndex");

-- CreateIndex
CREATE INDEX "escrow_transactions_retainerSubscriptionId_idx" ON "escrow_transactions"("retainerSubscriptionId");

-- AddForeignKey
ALTER TABLE "escrow_transactions" ADD CONSTRAINT "escrow_transactions_packagePurchaseId_fkey" FOREIGN KEY ("packagePurchaseId") REFERENCES "package_purchases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "escrow_transactions" ADD CONSTRAINT "escrow_transactions_retainerSubscriptionId_fkey" FOREIGN KEY ("retainerSubscriptionId") REFERENCES "retainer_subscriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "package_purchases" ADD CONSTRAINT "package_purchases_counselorId_fkey" FOREIGN KEY ("counselorId") REFERENCES "counselors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "package_purchases" ADD CONSTRAINT "package_purchases_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "coach_services"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "retainer_subscriptions" ADD CONSTRAINT "retainer_subscriptions_counselorId_fkey" FOREIGN KEY ("counselorId") REFERENCES "counselors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "retainer_subscriptions" ADD CONSTRAINT "retainer_subscriptions_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "coach_services"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Discount codes, redemptions and bespoke quotes.
--
-- One discount engine for every owner type, so subsystem D reuses it for
-- course and church codes. Owner scoping is enforced in
-- src/lib/pricing/discounts.ts and is a security boundary: a code owned by one
-- counselor must not be able to discount another counselor's service.

-- CreateEnum
CREATE TYPE "DiscountOwnerType" AS ENUM ('COUNSELOR', 'CHURCH', 'PLATFORM');

-- CreateEnum
CREATE TYPE "DiscountType" AS ENUM ('PERCENTAGE', 'FIXED_AMOUNT');

-- CreateEnum
CREATE TYPE "QuoteStatus" AS ENUM ('SENT', 'ACCEPTED', 'EXPIRED', 'WITHDRAWN');

-- CreateTable
CREATE TABLE "discount_codes" (
    "id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "ownerType" "DiscountOwnerType" NOT NULL,
    "ownerCounselorId" UUID,
    "ownerChurchId" UUID,
    "discountType" "DiscountType" NOT NULL,
    "discountValue" INTEGER NOT NULL,
    "currency" VARCHAR(3),
    "maxRedemptions" INTEGER NOT NULL DEFAULT 1000,
    "currentRedemptions" INTEGER NOT NULL DEFAULT 0,
    "perClientLimit" INTEGER NOT NULL DEFAULT 1,
    "validFrom" TIMESTAMPTZ(6) NOT NULL,
    "validUntil" TIMESTAMPTZ(6) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isSingleUse" BOOLEAN NOT NULL DEFAULT false,
    "note" VARCHAR(200),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "discount_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "discount_redemptions" (
    "id" UUID NOT NULL,
    "codeId" UUID NOT NULL,
    "subjectId" UUID NOT NULL,
    "escrowId" UUID NOT NULL,
    "discountCents" INTEGER NOT NULL,
    "redeemedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "discount_redemptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_quotes" (
    "id" UUID NOT NULL,
    "counselorId" UUID NOT NULL,
    "subjectId" UUID NOT NULL,
    "title" VARCHAR(150) NOT NULL,
    "description" TEXT,
    "amountCents" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "includedDeliverables" TEXT NOT NULL,
    "exclusions" TEXT NOT NULL,
    "contentHash" VARCHAR(64) NOT NULL,
    "expiresAt" TIMESTAMPTZ(6) NOT NULL,
    "status" "QuoteStatus" NOT NULL DEFAULT 'SENT',
    "acceptedEscrowId" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "service_quotes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "discount_codes_code_key" ON "discount_codes"("code");

-- CreateIndex
CREATE INDEX "discount_codes_ownerCounselorId_isActive_idx" ON "discount_codes"("ownerCounselorId", "isActive");

-- CreateIndex
CREATE INDEX "discount_codes_isActive_validUntil_idx" ON "discount_codes"("isActive", "validUntil");

-- CreateIndex
CREATE UNIQUE INDEX "discount_redemptions_escrowId_key" ON "discount_redemptions"("escrowId");

-- CreateIndex
CREATE INDEX "discount_redemptions_codeId_subjectId_idx" ON "discount_redemptions"("codeId", "subjectId");

-- CreateIndex
CREATE INDEX "service_quotes_subjectId_status_idx" ON "service_quotes"("subjectId", "status");

-- CreateIndex
CREATE INDEX "service_quotes_counselorId_status_idx" ON "service_quotes"("counselorId", "status");

-- AddForeignKey
ALTER TABLE "discount_codes" ADD CONSTRAINT "discount_codes_ownerCounselorId_fkey" FOREIGN KEY ("ownerCounselorId") REFERENCES "counselors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discount_redemptions" ADD CONSTRAINT "discount_redemptions_codeId_fkey" FOREIGN KEY ("codeId") REFERENCES "discount_codes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_quotes" ADD CONSTRAINT "service_quotes_counselorId_fkey" FOREIGN KEY ("counselorId") REFERENCES "counselors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

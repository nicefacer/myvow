-- My Services: coach storefront products (CoachProduct family).
-- Adds products, packages, benefits, extras, faqs, media and reviews as new
-- tables under coach_profiles. CoachService and its escrow relations are
-- untouched. See docs/superpowers/specs/2026-09-28-coach-my-services-design.md.

-- CreateEnum
CREATE TYPE "CoachProductType" AS ENUM ('ONE_ON_ONE', 'GROUP', 'COURSE', 'WEBINAR', 'WORKBOOK', 'SUBSCRIPTION', 'PACKAGE', 'CUSTOM');

-- CreateEnum
CREATE TYPE "CoachProductVisibility" AS ENUM ('DRAFT', 'PUBLISHED', 'PRIVATE');

-- CreateEnum
CREATE TYPE "CoachPackageTier" AS ENUM ('BASIC', 'STANDARD', 'PREMIUM');

-- CreateEnum
CREATE TYPE "CoachProductMediaKind" AS ENUM ('IMAGE', 'VIDEO', 'PDF', 'AUDIO');

-- CreateTable
CREATE TABLE "coach_products" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "productType" "CoachProductType" NOT NULL,
    "title" TEXT NOT NULL,
    "tagline" TEXT,
    "category" TEXT,
    "subcategory" TEXT,
    "language" TEXT,
    "deliveryMethods" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "description" TEXT NOT NULL,
    "heroMediaId" TEXT,
    "visibility" "CoachProductVisibility" NOT NULL DEFAULT 'DRAFT',
    "metaTitle" TEXT,
    "metaDescription" TEXT,
    "bookingRequired" BOOLEAN NOT NULL DEFAULT false,
    "timezone" TEXT,
    "workingDays" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "hoursStart" TEXT,
    "hoursEnd" TEXT,
    "ratingAverage" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "ratingCount" INTEGER NOT NULL DEFAULT 0,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "coach_products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coach_product_packages" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "tier" "CoachPackageTier" NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "priceCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "sessionLengthMinutes" INTEGER,
    "sessionCount" INTEGER,
    "deliveryDays" INTEGER,
    "emailSupport" BOOLEAN NOT NULL DEFAULT false,
    "resources" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "originalPriceCents" INTEGER,
    "discountPercent" INTEGER,
    "discountEndsAt" TIMESTAMP(3),
    "couponCode" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "coach_product_packages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coach_product_benefits" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "coach_product_benefits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coach_product_extras" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "priceCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "coach_product_extras_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coach_product_faqs" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "coach_product_faqs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coach_product_media" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "mediaObjectId" UUID NOT NULL,
    "kind" "CoachProductMediaKind" NOT NULL,
    "caption" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "coach_product_media_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coach_product_reviews" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "overall" INTEGER NOT NULL,
    "communication" INTEGER NOT NULL,
    "knowledge" INTEGER NOT NULL,
    "helpfulness" INTEGER NOT NULL,
    "wouldRecommend" BOOLEAN NOT NULL,
    "comment" TEXT NOT NULL,
    "moderationStatus" TEXT NOT NULL DEFAULT 'APPROVED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "coach_product_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "coach_products_profileId_visibility_idx" ON "coach_products"("profileId", "visibility");

-- CreateIndex
CREATE UNIQUE INDEX "coach_products_profileId_slug_key" ON "coach_products"("profileId", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "coach_product_packages_productId_tier_key" ON "coach_product_packages"("productId", "tier");

-- CreateIndex
CREATE INDEX "coach_product_benefits_productId_sortOrder_idx" ON "coach_product_benefits"("productId", "sortOrder");

-- CreateIndex
CREATE INDEX "coach_product_extras_productId_sortOrder_idx" ON "coach_product_extras"("productId", "sortOrder");

-- CreateIndex
CREATE INDEX "coach_product_faqs_productId_sortOrder_idx" ON "coach_product_faqs"("productId", "sortOrder");

-- CreateIndex
CREATE INDEX "coach_product_media_productId_sortOrder_idx" ON "coach_product_media"("productId", "sortOrder");

-- CreateIndex
CREATE INDEX "coach_product_reviews_productId_moderationStatus_createdAt_idx" ON "coach_product_reviews"("productId", "moderationStatus", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "coach_product_reviews_productId_userId_key" ON "coach_product_reviews"("productId", "userId");

-- AddForeignKey
ALTER TABLE "coach_products" ADD CONSTRAINT "coach_products_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "coach_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_product_packages" ADD CONSTRAINT "coach_product_packages_productId_fkey" FOREIGN KEY ("productId") REFERENCES "coach_products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_product_benefits" ADD CONSTRAINT "coach_product_benefits_productId_fkey" FOREIGN KEY ("productId") REFERENCES "coach_products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_product_extras" ADD CONSTRAINT "coach_product_extras_productId_fkey" FOREIGN KEY ("productId") REFERENCES "coach_products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_product_faqs" ADD CONSTRAINT "coach_product_faqs_productId_fkey" FOREIGN KEY ("productId") REFERENCES "coach_products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_product_media" ADD CONSTRAINT "coach_product_media_productId_fkey" FOREIGN KEY ("productId") REFERENCES "coach_products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_product_media" ADD CONSTRAINT "coach_product_media_mediaObjectId_fkey" FOREIGN KEY ("mediaObjectId") REFERENCES "media_objects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_product_reviews" ADD CONSTRAINT "coach_product_reviews_productId_fkey" FOREIGN KEY ("productId") REFERENCES "coach_products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_product_reviews" ADD CONSTRAINT "coach_product_reviews_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
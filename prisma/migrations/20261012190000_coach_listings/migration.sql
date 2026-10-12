-- Slice 25c: coach-created programs and events, free vs paid listings.

-- AlterTable
ALTER TABLE "program_listings" ADD COLUMN     "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
ADD COLUMN     "deliveryMode" VARCHAR(16),
ADD COLUMN     "endDate" TIMESTAMP(3),
ADD COLUMN     "imageUrl" TEXT,
ADD COLUMN     "isFree" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "location" TEXT,
ADD COLUMN     "priceCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "scheduleText" VARCHAR(200),
ADD COLUMN     "startDate" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "promotion_requests" ADD COLUMN     "listingFeeCents" INTEGER,
ADD COLUMN     "listingFeeCurrency" VARCHAR(3),
ADD COLUMN     "listingPaidAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "listing_fees" (
    "id" TEXT NOT NULL,
    "entityType" "PromotionEntityType" NOT NULL,
    "priceCents" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "listing_fees_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "listing_fees_entityType_key" ON "listing_fees"("entityType");

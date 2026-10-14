-- CreateEnum
CREATE TYPE "CoachStorefrontEventKind" AS ENUM ('SEARCH_IMPRESSION', 'SEARCH_CLICK', 'PROFILE_VIEW', 'PRODUCT_VIEW', 'SECTION_CLICK', 'CHECKOUT_STARTED', 'CHECKOUT_ABANDONED', 'CHECKOUT_SUCCEEDED', 'CHECKOUT_FAILED', 'NOT_FOUND');


-- CreateTable
CREATE TABLE "coach_storefront_events" (
    "id" UUID NOT NULL,
    "profileId" TEXT NOT NULL,
    "kind" "CoachStorefrontEventKind" NOT NULL,
    "targetKey" VARCHAR(200),
    "position" INTEGER,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coach_storefront_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "coach_storefront_events_profileId_kind_createdAt_idx" ON "coach_storefront_events"("profileId", "kind", "createdAt");

-- CreateIndex
CREATE INDEX "coach_storefront_events_kind_createdAt_idx" ON "coach_storefront_events"("kind", "createdAt");

-- AddForeignKey
ALTER TABLE "coach_storefront_events" ADD CONSTRAINT "coach_storefront_events_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "coach_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;


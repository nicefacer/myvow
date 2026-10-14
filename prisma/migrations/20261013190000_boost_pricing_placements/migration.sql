-- Slice 22 (6.4): one boost price table, priced per (content type, placement).

-- CreateEnum
CREATE TYPE "BoostPlacement" AS ENUM ('DIRECTORY_TOP', 'CATEGORY_TOP', 'SEARCH_RESULTS_TOP', 'HOMEPAGE_FEATURED');

-- AlterEnum
ALTER TYPE "PromotionEntityType" ADD VALUE 'COACH_PROFILE';

-- boost_pricing: carry every existing price over rather than dropping it.
-- Each existing row priced the whole entity type, so it becomes that type's
-- DIRECTORY_TOP price; Decimal dollars become integer cents.
DROP INDEX "boost_pricing_entityType_key";
ALTER TABLE "boost_pricing"
  ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "placement" "BoostPlacement",
  ADD COLUMN "priceCents" INTEGER;
UPDATE "boost_pricing"
   SET "placement" = 'DIRECTORY_TOP',
       "priceCents" = ROUND("price" * 100)::INTEGER;
ALTER TABLE "boost_pricing"
  ALTER COLUMN "placement" SET NOT NULL,
  ALTER COLUMN "priceCents" SET NOT NULL,
  DROP COLUMN "price";
CREATE UNIQUE INDEX "boost_pricing_entityType_placement_key" ON "boost_pricing"("entityType", "placement");

-- AlterTable
ALTER TABLE "coach_profiles" ADD COLUMN     "boostOptIn" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "boostPlacement" "BoostPlacement",
ADD COLUMN     "boostedUntil" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "promotion_requests" ADD COLUMN     "amountCents" INTEGER,
ADD COLUMN     "boostDays" INTEGER,
ADD COLUMN     "placement" "BoostPlacement";

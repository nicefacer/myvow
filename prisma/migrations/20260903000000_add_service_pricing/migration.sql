-- coach_services.price becomes priceCents.
--
-- C1's booking route was converting the decimal with Number(price) * 100 on
-- every booking -- a decimal-to-float-to-cents round trip, which is the exact
-- hazard the integer minor-unit convention exists to prevent. Two-phase, like
-- the PHI cutover: the column is added, backfilled by
-- scripts/backfill-service-prices.ts, and `price` is dropped once every reader
-- is cut over.

-- CreateEnum
CREATE TYPE "PricingModel" AS ENUM ('FIXED', 'SLIDING_SCALE', 'INTRO');

-- AlterTable
ALTER TABLE "coach_services" ADD COLUMN     "introPerClientLimit" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "maxPriceCents" INTEGER,
ADD COLUMN     "minPriceCents" INTEGER,
ADD COLUMN     "priceCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "pricingModel" "PricingModel" NOT NULL DEFAULT 'FIXED',
ALTER COLUMN "price" DROP NOT NULL;

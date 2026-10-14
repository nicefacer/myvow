-- Slice 23: the community digital marketplace, and a boost catalogue an admin
-- can actually administer.
--
-- Three changes, each for a gap the brief exposed:
--
-- 1. `products` gains a seller. MyVow Shopping is a community digital
--    marketplace where approved members sell their own digital products, and
--    the table had no column to say whose a product was -- so nothing could
--    be aggregated by seller and no earnings could be attributed.
--
-- 2. `boost_pricing` gains the fields that make it a catalogue rather than
--    four numbers: a label, sell copy, an active flag and an order. The admin
--    owns the wording for the same reason they own the price.
--
-- 3. `boost_purchases` is new, and coach_profiles / coach_services gain the
--    boostedUntil column the boost catalogue needs to mean anything. A boost used to write `boostedUntil` onto the
--    entity and a ledger row somewhere else, with nothing joining them, so
--    nobody could say what was boosted, by whom, or whether it had expired.
--
-- NOTE for whoever regenerates this with `migrate diff`: the CHECK constraint
-- at the foot of this file is hand-written and invisible to schema.prisma, so
-- a regenerated diff will NOT contain it and `db:check` will not report its
-- absence as drift. Keep it.

-- AlterEnum
-- Current and completed work on a coach storefront.
--
-- Exactly ONE value, which matters: Postgres 11 and earlier cannot add more
-- than one enum value in a single migration (see the note Prisma emits in
-- 20260901...packages_and_retainers). One value is fine on every version, and
-- nothing in this migration USES 'WORK', which is the other restriction --
-- a value added inside a transaction cannot be referenced in that same
-- transaction.
ALTER TYPE "CoachStorefrontSectionKind" ADD VALUE 'WORK';

-- CreateEnum
CREATE TYPE "BoostPurchaseStatus" AS ENUM ('ACTIVE', 'EXPIRED', 'REFUNDED');

-- AlterTable
-- The owner's brief names a profile and a service as boostable, and the admin
-- catalogue prices both. Neither table had a boostedUntil column, so those two
-- prices would have taken money and done nothing -- which the exhaustive
-- switch in api/boost/payment refused to compile against.
ALTER TABLE "coach_profiles" ADD COLUMN     "boostedUntil" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "coach_services" ADD COLUMN     "boostedUntil" TIMESTAMP(3);

-- AlterTable
-- Every existing row is NGO stock, so sellerUserId is nullable and defaults to
-- NULL -- no backfill, and "has a seller" is exactly "is a member listing".
ALTER TABLE "products" ADD COLUMN     "sellerUserId" TEXT,
ADD COLUMN     "sellerApprovedAt" TIMESTAMP(3),
ADD COLUMN     "rejectionReason" TEXT;

-- AlterTable
-- The owner's rule for submitting a directory listing is free for a free
-- program and paid for a paid one. Event already had `isFree`;
-- program_listings had no price concept, so there was nothing for that rule to
-- read. Every existing row defaults to free, which is accurate: none of them
-- was submitted under a paid flow.
ALTER TABLE "program_listings" ADD COLUMN     "isFree" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "priceCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "currency" TEXT NOT NULL DEFAULT 'USD';

-- AlterTable
ALTER TABLE "boost_pricing" ADD COLUMN     "label" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "description" TEXT,
ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "sortOrder" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "boost_purchases" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "pricingId" TEXT,
    "pricePaid" DECIMAL(10,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "durationDays" INTEGER NOT NULL,
    "paymentMethod" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "status" "BoostPurchaseStatus" NOT NULL DEFAULT 'ACTIVE',
    "entityTitle" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "boost_purchases_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "products_sellerUserId_status_idx" ON "products"("sellerUserId", "status");

-- CreateIndex
CREATE INDEX "boost_purchases_userId_createdAt_idx" ON "boost_purchases"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "boost_purchases_entityType_entityId_idx" ON "boost_purchases"("entityType", "entityId");

-- CreateIndex
-- The expiry sweep's query: ACTIVE rows whose endsAt has passed.
CREATE INDEX "boost_purchases_status_endsAt_idx" ON "boost_purchases"("status", "endsAt");

-- AddForeignKey
-- SetNull, not Cascade: a seller deleting their account must not take down a
-- product carrying order history and reviews. The deletion path unpublishes
-- the listing instead.
ALTER TABLE "products" ADD CONSTRAINT "products_sellerUserId_fkey" FOREIGN KEY ("sellerUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "boost_purchases" ADD CONSTRAINT "boost_purchases_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
-- SetNull: withdrawing a boost type must not destroy the receipts for boosts
-- already sold under it.
ALTER TABLE "boost_purchases" ADD CONSTRAINT "boost_purchases_pricingId_fkey" FOREIGN KEY ("pricingId") REFERENCES "boost_pricing"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- HAND-WRITTEN: digital-only on the seller path.
--
-- The owner's rule for MyVow Shopping is that members sell digital products
-- only. The seller route enforces that, but a route is one caller: a seeding
-- script, an admin tool or the next API written against this table is not
-- bound by it, and `isPhysical` DEFAULTS to true, so forgetting to set it
-- produces exactly the row this forbids.
--
-- NGO stock (sellerUserId IS NULL) is unaffected and may be physical, which
-- is why this is a conditional constraint rather than a column default change.
ALTER TABLE "products" ADD CONSTRAINT "products_seller_digital_only"
  CHECK ("sellerUserId" IS NULL OR "isPhysical" = false);

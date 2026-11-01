-- Church billing: a church administrator subscribes to a published church
-- plan (CHURCH_TIERS in src/lib/pricing.ts) through Stripe Checkout, the same
-- way members subscribe to ChatRestore. The three columns below are written
-- only by the signed Stripe webhook (src/lib/church/subscription.ts).
--
-- Existing rows default to billingStatus 'NONE': every church on record today
-- was onboarded by staff as a pilot and has never been billed.

-- AlterTable
ALTER TABLE "churches" ADD COLUMN "stripeCustomerId" VARCHAR(255),
ADD COLUMN "stripeSubscriptionId" VARCHAR(255),
ADD COLUMN "billingStatus" VARCHAR(20) NOT NULL DEFAULT 'NONE';

-- CreateIndex
CREATE UNIQUE INDEX "churches_stripeSubscriptionId_key" ON "churches"("stripeSubscriptionId");

-- The four states src/lib/church/subscription.ts knows. Anything else is a
-- bug, and is refused here rather than silently shown on the dashboard.
ALTER TABLE "churches" ADD CONSTRAINT "churches_billing_status_known"
  CHECK ("billingStatus" IN ('NONE', 'ACTIVE', 'PAST_DUE', 'CANCELED'));

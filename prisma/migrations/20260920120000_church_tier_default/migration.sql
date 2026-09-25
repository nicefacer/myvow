-- Church.subscriptionTier now defaults to COMMUNITY, an id that names a real
-- published church plan (CHURCH_TIERS in src/lib/pricing.ts). It defaulted to
-- 'Standard', which matched no published plan. No church rows exist, so no
-- backfill is needed; a legacy 'Standard' row would still resolve to null in
-- publishedPlanFor and show as unmatched rather than being silently priced.


-- AlterTable
ALTER TABLE "churches" ALTER COLUMN "subscriptionTier" SET DEFAULT 'COMMUNITY';


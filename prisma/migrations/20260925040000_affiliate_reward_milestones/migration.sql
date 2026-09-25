-- Slice 5 Friends affiliate reward, owner-confirmed 2026-09-25: replaces the
-- earlier $10-per-referral cash placeholder. 10 distinct referred members who
-- reach a paid ChatRestore tier earns the referrer 1 month free of Covenant
-- Stander, granted as a `compUntil` floor rather than a real Stripe
-- subscription -- see src/lib/referral-rewards.ts and resolveCompPlan in
-- src/lib/plans.ts.
-- Generated with `prisma migrate diff --from-migrations` per docs/schema-changes.md.
-- The `DROP INDEX "sermon_chunks_embedding_idx"` the diff always emits is
-- removed by hand: it is the pgvector ivfflat index, invisible to
-- schema.prisma, and leaving it in would drop a real index unrelated to this
-- change.

-- AlterTable
ALTER TABLE "covenant_subscriptions" ADD COLUMN     "compUntil" TIMESTAMP(3);

-- AlterTable: rewardedAt (the old per-referral $10 cash-payout flag) is
-- repurposed as paidAt -- "this referral first reached a paid tier", which is
-- what the milestone count now reads. No data to preserve: the old cash
-- reward never shipped past Slice 5's own placeholder.
ALTER TABLE "referral_attributions" DROP COLUMN "rewardedAt",
ADD COLUMN     "paidAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "affiliate_rewards" (
    "id" TEXT NOT NULL,
    "referrerUserId" TEXT NOT NULL,
    "milestone" INTEGER NOT NULL,
    "paidReferralCount" INTEGER NOT NULL,
    "tier" TEXT NOT NULL DEFAULT 'STANDER',
    "compUntil" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "affiliate_rewards_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "affiliate_rewards_referrerUserId_idx" ON "affiliate_rewards"("referrerUserId");

-- CreateIndex
CREATE UNIQUE INDEX "affiliate_rewards_referrerUserId_milestone_key" ON "affiliate_rewards"("referrerUserId", "milestone");

-- AddForeignKey
ALTER TABLE "affiliate_rewards" ADD CONSTRAINT "affiliate_rewards_referrerUserId_fkey" FOREIGN KEY ("referrerUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

import { prisma } from '@/lib/prisma'
import { PLAN_RANK, type Plan } from '@/lib/plans'

/**
 * Owner-confirmed 2026-09-25 affiliate reward rule, replacing the earlier
 * $10-per-referral cash placeholder: every PAID_REFERRALS_PER_REWARD distinct
 * referred members who reach a paid ChatRestore tier (STANDER or MIRACLE)
 * earns the referrer AFFILIATE_REWARD_MONTHS free of AFFILIATE_REWARD_TIER.
 * Each block of 10 grants exactly one reward -- 20 paid referrals is 2
 * grants, never more, never double-counted (see AffiliateReward's unique
 * constraint in schema.prisma).
 */
export const PAID_REFERRALS_PER_REWARD = 10
export const AFFILIATE_REWARD_TIER: Plan = 'STANDER'
export const AFFILIATE_REWARD_MONTHS = 1

function addMonths(date: Date, months: number): Date {
  const d = new Date(date.getTime())
  d.setMonth(d.getMonth() + months)
  return d
}

/**
 * Marks a referral as "became paid" the first time the referred member
 * reaches a paid tier, then re-evaluates the referrer's milestone rewards.
 * Called from the ai_subscription checkout-completed handler in
 * stripe-checkout.ts, after the tier itself is granted.
 *
 * Idempotent and self-healing against a redelivered webhook or a retry after
 * a partial failure:
 *  - ReferralAttribution.paidAt is set once, permanently -- a later
 *    downgrade (cancel) or re-upgrade never unsets or re-sets it, so a
 *    referral counts exactly once no matter how many times its tier changes.
 *  - grantAffiliateRewardsIfDue recomputes the paid-referral count fresh on
 *    every call and each milestone has its own unique-constraint-backed
 *    grant, so calling it again (paidAt already set, or a milestone already
 *    granted) is a harmless no-op -- which is why it always runs here, not
 *    only the first time paidAt is set.
 *
 * A member with no attribution (organic signup) is a silent no-op -- most
 * purchases have nothing to reward.
 */
export async function payAffiliateRewardIfDue(purchasingUserId: string): Promise<void> {
  try {
    const attribution = await prisma.referralAttribution.findUnique({
      where: { referredUserId: purchasingUserId },
      select: { id: true, referrerUserId: true, paidAt: true },
    })
    if (!attribution) return

    if (!attribution.paidAt) {
      await prisma.referralAttribution.update({
        where: { id: attribution.id },
        data: { paidAt: new Date() },
      })
    }

    await grantAffiliateRewardsIfDue(attribution.referrerUserId)
  } catch (err) {
    // A missed reward is a support ticket, not a broken purchase -- the
    // tier itself is already granted by the time this runs.
    console.error('[referral-rewards] could not process affiliate reward', err)
  }
}

/**
 * Recomputes how many milestone rewards a referrer has earned and grants any
 * that are newly due. Safe to call any number of times for the same
 * referrer -- each milestone is a one-time insert (AffiliateReward's unique
 * [referrerUserId, milestone]), so re-running after the last granted
 * milestone is a no-op.
 */
export async function grantAffiliateRewardsIfDue(referrerUserId: string): Promise<void> {
  const paidReferralCount = await prisma.referralAttribution.count({
    where: { referrerUserId, paidAt: { not: null } },
  })
  const rewardsEarned = Math.floor(paidReferralCount / PAID_REFERRALS_PER_REWARD)
  if (rewardsEarned < 1) return

  const grantsGiven = await prisma.affiliateReward.count({ where: { referrerUserId } })
  if (rewardsEarned <= grantsGiven) return

  for (let milestone = grantsGiven + 1; milestone <= rewardsEarned; milestone++) {
    await grantOneReward(referrerUserId, milestone, paidReferralCount)
  }
}

/**
 * Grants exactly one milestone: extends (or sets) the referrer's
 * CovenantSubscription.compUntil by AFFILIATE_REWARD_MONTHS from whichever is
 * later -- their existing compUntil (stacking un-expired comp time) or now --
 * and writes the matching AffiliateReward audit row in the same transaction.
 *
 * Deliberately does NOT touch `tier`/`status`: resolvePlan (src/lib/plans.ts)
 * floors the plan at STANDER from compUntil alone, independent of billing
 * state, which is what keeps this immune to the Stripe webhook downgrade path
 * and what makes "stack as credit, never downgrade" automatic -- a referrer
 * already on MIRACLE via real billing is unaffected by this grant until their
 * real billing lapses below STANDER, at which point the comp still floors
 * them at STANDER until compUntil passes.
 *
 * A duplicate grant for the same milestone (redelivered webhook, or a race
 * between two qualifying purchases both crossing the threshold at once) hits
 * the unique constraint and is caught as a no-op.
 */
async function grantOneReward(
  referrerUserId: string,
  milestone: number,
  paidReferralCount: number
): Promise<void> {
  const now = new Date()
  try {
    await prisma.$transaction(async (tx) => {
      const existing = await tx.covenantSubscription.findUnique({
        where: { userId: referrerUserId },
        select: { compUntil: true },
      })
      const extendFrom = existing?.compUntil && existing.compUntil > now ? existing.compUntil : now
      const compUntil = addMonths(extendFrom, AFFILIATE_REWARD_MONTHS)

      // Created first: if this milestone was already granted (race or
      // redelivery), the unique constraint aborts the whole transaction
      // before compUntil is touched.
      await tx.affiliateReward.create({
        data: { referrerUserId, milestone, paidReferralCount, tier: AFFILIATE_REWARD_TIER, compUntil },
      })

      await tx.covenantSubscription.upsert({
        where: { userId: referrerUserId },
        update: { compUntil },
        create: { userId: referrerUserId, compUntil },
      })
    })
  } catch (err: unknown) {
    const code = (err as { code?: string } | null)?.code
    if (code === 'P2002') return // already granted (race/redelivery) -- no-op
    throw err
  }
}

export type AffiliateRewardStatus = {
  /** Distinct referred members who have ever reached a paid tier. */
  paidReferralCount: number
  /** Milestone rewards granted so far (floor(paidReferralCount / 10), but read from the audit table). */
  rewardsGranted: number
  /** Paid referrals accrued toward the *next* reward (0-9). */
  progressCurrent: number
  /** PAID_REFERRALS_PER_REWARD, for the UI to render "X/10". */
  progressNeeded: number
  /** The referrer's own active comp expiration, if any (may be in the past, or null). */
  compUntil: Date | null
}

/** Friends/affiliate UI: progress toward the next reward, and rewards already granted. */
export async function getAffiliateRewardStatus(referrerUserId: string): Promise<AffiliateRewardStatus> {
  const [paidReferralCount, rewardsGranted, subscription] = await Promise.all([
    prisma.referralAttribution.count({ where: { referrerUserId, paidAt: { not: null } } }),
    prisma.affiliateReward.count({ where: { referrerUserId } }),
    prisma.covenantSubscription.findUnique({
      where: { userId: referrerUserId },
      select: { compUntil: true },
    }),
  ])
  return {
    paidReferralCount,
    rewardsGranted,
    progressCurrent: paidReferralCount % PAID_REFERRALS_PER_REWARD,
    progressNeeded: PAID_REFERRALS_PER_REWARD,
    compUntil: subscription?.compUntil ?? null,
  }
}

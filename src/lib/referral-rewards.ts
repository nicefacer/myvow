import { prisma } from '@/lib/prisma'

/**
 * ASSUMPTION FLAGGED FOR THE OWNER: the spec did not confirm an affiliate
 * reward amount. $10 flat per converted friend is a placeholder so the
 * attribution -> reward -> wallet flow is real and testable now; replace
 * with the owner's real figure (or a tiered/percentage scheme) in one place.
 */
export const AFFILIATE_REWARD_AMOUNT = 10

/**
 * Pays the affiliate reward for a friend's first ChatRestore purchase
 * (Slice 5 item 2). Called from the ai_subscription checkout-completed
 * handler in stripe-checkout.ts, after the tier itself is granted.
 *
 * Idempotent against a redelivered webhook: ReferralAttribution.rewardedAt
 * is set inside the same transaction as the wallet credit, and a row that
 * already has it is skipped. A member with no attribution (organic signup)
 * is a silent no-op -- most purchases have nothing to reward.
 */
export async function payAffiliateRewardIfDue(purchasingUserId: string): Promise<void> {
  try {
    const attribution = await prisma.referralAttribution.findUnique({
      where: { referredUserId: purchasingUserId },
      select: { id: true, referrerUserId: true, rewardedAt: true },
    })
    if (!attribution || attribution.rewardedAt) return

    await prisma.$transaction([
      prisma.wallet.upsert({
        where: { userId: attribution.referrerUserId },
        update: { balance: { increment: AFFILIATE_REWARD_AMOUNT } },
        create: { userId: attribution.referrerUserId, balance: AFFILIATE_REWARD_AMOUNT },
      }),
      prisma.ledgerTransaction.create({
        data: {
          receiverId: attribution.referrerUserId,
          amount: AFFILIATE_REWARD_AMOUNT,
          type: 'AFFILIATE_REWARD',
          status: 'COMPLETED',
          description: 'Affiliate reward: a referred friend purchased a ChatRestore plan.',
        },
      }),
      prisma.referralAttribution.update({
        where: { id: attribution.id },
        data: { rewardedAt: new Date() },
      }),
    ])
  } catch (err) {
    // A missed reward is a support ticket, not a broken purchase -- the
    // tier itself is already granted by the time this runs.
    console.error('[referral-rewards] could not pay affiliate reward', err)
  }
}

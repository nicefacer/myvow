/**
 * @jest-environment node
 */
export {} // force module scope, matching the other *.integration.test.ts files

const TEST_DB = 'myvow_test'
function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}
process.env.DATABASE_URL = testDatabaseUrl()

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const { getOrCreateReferralLinks, recordReferralConversion } = require('@/lib/referrals')
const {
  payAffiliateRewardIfDue,
  grantAffiliateRewardsIfDue,
  getAffiliateRewardStatus,
  PAID_REFERRALS_PER_REWARD,
  AFFILIATE_REWARD_TIER,
} = require('@/lib/referral-rewards')
const { getUserPlan } = require('@/lib/plans')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

async function makeUser() {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`
  return prisma.user.create({
    data: { email: `ref-${suffix}@test.invalid`, firstName: 'Ref', lastName: 'Test' },
    select: { id: true },
  })
}

/** Attributes a fresh friend to `referrer` and returns the friend's id. */
async function attributeFriend(referrer: { id: string }) {
  const friend = await makeUser()
  const [link] = await getOrCreateReferralLinks(referrer.id)
  await recordReferralConversion(link.code, friend.id)
  return friend
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
})
afterAll(async () => { await prisma.$disconnect() })

describe('Referral attribution', () => {
  it('a signup carrying a code is attributed to the specific referrer', async () => {
    const referrer = await makeUser()
    const friend = await attributeFriend(referrer)

    const attribution = await prisma.referralAttribution.findUnique({ where: { referredUserId: friend.id } })
    expect(attribution?.referrerUserId).toBe(referrer.id)
    expect(attribution?.paidAt).toBeNull()
  })

  it('an unknown code is a silent no-op', async () => {
    const friend = await makeUser()
    await expect(recordReferralConversion('NOTAREALCODE', friend.id)).resolves.toBeUndefined()
    const attribution = await prisma.referralAttribution.findUnique({ where: { referredUserId: friend.id } })
    expect(attribution).toBeNull()
  })
})

describe('Affiliate reward: 10 paid referrals -> 1 month free Covenant Stander (owner-confirmed 2026-09-25)', () => {
  it("marks the attribution paid on a friend's first ChatRestore purchase, but grants nothing below the threshold", async () => {
    const referrer = await makeUser()
    const friend = await attributeFriend(referrer)

    await payAffiliateRewardIfDue(friend.id)

    const attribution = await prisma.referralAttribution.findUnique({ where: { referredUserId: friend.id } })
    expect(attribution?.paidAt).not.toBeNull()

    const status = await getAffiliateRewardStatus(referrer.id)
    expect(status.paidReferralCount).toBe(1)
    expect(status.rewardsGranted).toBe(0)
    expect(status.progressCurrent).toBe(1)
    expect(status.progressNeeded).toBe(PAID_REFERRALS_PER_REWARD)
    expect(status.compUntil).toBeNull()

    // No comp granted yet -- the referrer's own plan is untouched.
    expect(await getUserPlan(referrer.id)).toBe('FREE')
  })

  it('a redelivered purchase event does not double-count the same friend', async () => {
    const referrer = await makeUser()
    const friend = await attributeFriend(referrer)

    await payAffiliateRewardIfDue(friend.id)
    await payAffiliateRewardIfDue(friend.id) // redelivery

    const status = await getAffiliateRewardStatus(referrer.id)
    expect(status.paidReferralCount).toBe(1)
  })

  it('a purchase from a non-referred user is a silent no-op', async () => {
    const u = await makeUser()
    await expect(payAffiliateRewardIfDue(u.id)).resolves.toBeUndefined()
    const sub = await prisma.covenantSubscription.findUnique({ where: { userId: u.id } })
    expect(sub).toBeNull()
  })

  it('the 10th paid referral grants exactly one reward: compUntil ~1 month out, plan floors at STANDER', async () => {
    const referrer = await makeUser()
    const friends = []
    for (let i = 0; i < PAID_REFERRALS_PER_REWARD; i++) {
      friends.push(await attributeFriend(referrer))
    }

    for (let i = 0; i < friends.length - 1; i++) {
      await payAffiliateRewardIfDue(friends[i].id)
    }
    // Not yet at 10 -- no reward.
    expect((await getAffiliateRewardStatus(referrer.id)).rewardsGranted).toBe(0)

    // The 10th purchase crosses the threshold.
    await payAffiliateRewardIfDue(friends[friends.length - 1].id)

    const status = await getAffiliateRewardStatus(referrer.id)
    expect(status.paidReferralCount).toBe(PAID_REFERRALS_PER_REWARD)
    expect(status.rewardsGranted).toBe(1)
    expect(status.progressCurrent).toBe(0)
    expect(status.compUntil).not.toBeNull()

    const now = Date.now()
    const compUntilMs = new Date(status.compUntil).getTime()
    expect(compUntilMs).toBeGreaterThan(now)
    // Roughly 1 month out (27-32 days), not some arbitrary duration.
    const days = (compUntilMs - now) / (1000 * 60 * 60 * 24)
    expect(days).toBeGreaterThan(25)
    expect(days).toBeLessThan(33)

    expect(await getUserPlan(referrer.id)).toBe(AFFILIATE_REWARD_TIER)

    const rewardRow = await prisma.affiliateReward.findUnique({
      where: { referrerUserId_milestone: { referrerUserId: referrer.id, milestone: 1 } },
    })
    expect(rewardRow).not.toBeNull()
    expect(rewardRow?.paidReferralCount).toBe(PAID_REFERRALS_PER_REWARD)
  })

  it('20 paid referrals grants exactly 2 rewards, never more (idempotent milestone tracking)', async () => {
    const referrer = await makeUser()
    for (let i = 0; i < PAID_REFERRALS_PER_REWARD * 2; i++) {
      const friend = await attributeFriend(referrer)
      await payAffiliateRewardIfDue(friend.id)
    }

    const status = await getAffiliateRewardStatus(referrer.id)
    expect(status.paidReferralCount).toBe(20)
    expect(status.rewardsGranted).toBe(2)

    const rewardRows = await prisma.affiliateReward.findMany({ where: { referrerUserId: referrer.id } })
    expect(rewardRows).toHaveLength(2)
    expect(rewardRows.map((r: any) => r.milestone).sort()).toEqual([1, 2])
  })

  it('re-running grantAffiliateRewardsIfDue after a reward is already granted is a no-op', async () => {
    const referrer = await makeUser()
    for (let i = 0; i < PAID_REFERRALS_PER_REWARD; i++) {
      const friend = await attributeFriend(referrer)
      await payAffiliateRewardIfDue(friend.id)
    }
    const before = await getAffiliateRewardStatus(referrer.id)

    await grantAffiliateRewardsIfDue(referrer.id)
    await grantAffiliateRewardsIfDue(referrer.id)

    const after = await getAffiliateRewardStatus(referrer.id)
    expect(after.rewardsGranted).toBe(before.rewardsGranted)
    expect(after.compUntil).toEqual(before.compUntil)
  })

  it('stacks rather than downgrading: a referrer already on MIRACLE keeps MIRACLE after earning the reward', async () => {
    const referrer = await makeUser()
    await prisma.covenantSubscription.create({
      data: { userId: referrer.id, tier: 'MIRACLE', status: 'ACTIVE' },
    })

    for (let i = 0; i < PAID_REFERRALS_PER_REWARD; i++) {
      const friend = await attributeFriend(referrer)
      await payAffiliateRewardIfDue(friend.id)
    }

    // Still MIRACLE -- the comp floors at STANDER, which is lower, so the
    // real (higher) billed tier wins under resolvePlan's max() rule.
    expect(await getUserPlan(referrer.id)).toBe('MIRACLE')

    const sub = await prisma.covenantSubscription.findUnique({ where: { userId: referrer.id } })
    expect(sub?.tier).toBe('MIRACLE')
    expect(sub?.compUntil).not.toBeNull()
  })

  it('survives a Stripe downgrade to FREE while the comp is still active (immune to webhook clobbering)', async () => {
    const referrer = await makeUser()
    for (let i = 0; i < PAID_REFERRALS_PER_REWARD; i++) {
      const friend = await attributeFriend(referrer)
      await payAffiliateRewardIfDue(friend.id)
    }
    expect(await getUserPlan(referrer.id)).toBe('STANDER')

    // Simulate the Stripe webhook downgrade path (ai-subscription.ts'
    // downgradeAiSubscriptionToFree): it only ever writes tier/status.
    await prisma.covenantSubscription.update({
      where: { userId: referrer.id },
      data: { tier: 'FREE', status: 'CANCELED', stripeSubId: null },
    })

    // The comp (compUntil) is untouched by that write, so the referrer still
    // resolves to STANDER.
    expect(await getUserPlan(referrer.id)).toBe('STANDER')
  })
})

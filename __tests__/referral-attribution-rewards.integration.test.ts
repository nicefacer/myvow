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
const { payAffiliateRewardIfDue, AFFILIATE_REWARD_AMOUNT } = require('@/lib/referral-rewards')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

async function makeUser() {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`
  return prisma.user.create({
    data: { email: `ref-${suffix}@test.invalid`, firstName: 'Ref', lastName: 'Test' },
    select: { id: true },
  })
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
})
afterAll(async () => { await prisma.$disconnect() })

describe('Referral attribution + affiliate payout', () => {
  it('a signup carrying a code is attributed to the specific referrer', async () => {
    const referrer = await makeUser()
    const friend = await makeUser()
    const [link] = await getOrCreateReferralLinks(referrer.id)

    await recordReferralConversion(link.code, friend.id)

    const attribution = await prisma.referralAttribution.findUnique({ where: { referredUserId: friend.id } })
    expect(attribution?.referrerUserId).toBe(referrer.id)
    expect(attribution?.rewardedAt).toBeNull()
  })

  it('an unknown code is a silent no-op', async () => {
    const friend = await makeUser()
    await expect(recordReferralConversion('NOTAREALCODE', friend.id)).resolves.toBeUndefined()
    const attribution = await prisma.referralAttribution.findUnique({ where: { referredUserId: friend.id } })
    expect(attribution).toBeNull()
  })

  it("a friend's ChatRestore purchase pays the referrer's wallet and marks the attribution rewarded", async () => {
    const referrer = await makeUser()
    const friend = await makeUser()
    const [link] = await getOrCreateReferralLinks(referrer.id)
    await recordReferralConversion(link.code, friend.id)

    await payAffiliateRewardIfDue(friend.id)

    const wallet = await prisma.wallet.findUnique({ where: { userId: referrer.id } })
    expect(Number(wallet?.balance)).toBe(AFFILIATE_REWARD_AMOUNT)

    const ledgerRow = await prisma.ledgerTransaction.findFirst({ where: { receiverId: referrer.id, type: 'AFFILIATE_REWARD' } })
    expect(ledgerRow).not.toBeNull()

    const attribution = await prisma.referralAttribution.findUnique({ where: { referredUserId: friend.id } })
    expect(attribution?.rewardedAt).not.toBeNull()
  })

  it('a redelivered purchase event does not double-pay (idempotent)', async () => {
    const referrer = await makeUser()
    const friend = await makeUser()
    const [link] = await getOrCreateReferralLinks(referrer.id)
    await recordReferralConversion(link.code, friend.id)

    await payAffiliateRewardIfDue(friend.id)
    await payAffiliateRewardIfDue(friend.id) // redelivery

    const wallet = await prisma.wallet.findUnique({ where: { userId: referrer.id } })
    expect(Number(wallet?.balance)).toBe(AFFILIATE_REWARD_AMOUNT) // not doubled

    const rows = await prisma.ledgerTransaction.findMany({ where: { receiverId: referrer.id, type: 'AFFILIATE_REWARD' } })
    expect(rows).toHaveLength(1)
  })

  it('a purchase from a non-referred user is a silent no-op', async () => {
    const u = await makeUser()
    await expect(payAffiliateRewardIfDue(u.id)).resolves.toBeUndefined()
    const wallet = await prisma.wallet.findUnique({ where: { userId: u.id } })
    expect(wallet).toBeNull()
  })
})

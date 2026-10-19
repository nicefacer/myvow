/**
 * @jest-environment node
 */

/**
 * The user's fiat wallet (owner decision 2026-10-14) against a real database.
 * Pins: an admin debit is taken in full, even into the negative, and the
 * user's next earnings repay it before anything is withdrawable; a reason is
 * required and the admin recorded; spending never goes below zero, and two
 * spends cannot both take the same money; crypto entries never touch the fiat
 * balance; and a boost paid "from wallet" draws on it, while a boost of
 * content the member does not own draws nothing.
 * Run `npm run test:db:reset` first.
 */
export {}

const TEST_DB = 'myvow_test'
function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set; cannot derive the test database URL.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}
process.env.DATABASE_URL = testDatabaseUrl()

const getServerSession = jest.fn()
jest.mock('next-auth', () => ({ getServerSession: (...a: unknown[]) => getServerSession(...a) }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))
jest.mock('@/lib/notifications/notify', () => ({ notify: jest.fn() }))

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const wallet = require('@/lib/wallet/wallet') as typeof import('@/lib/wallet/wallet')
const { requestWithdrawal } = require('@/lib/money/requests') as typeof import('@/lib/money/requests')
const boostRoute = require('@/app/api/boost/payment/route') as typeof import('@/app/api/boost/payment/route')
const adminRoute = require('@/app/api/admin/wallets/route') as typeof import('@/app/api/admin/wallets/route')
const walletRoute = require('@/app/api/wallet/route') as typeof import('@/app/api/wallet/route')
/* eslint-enable @typescript-eslint/no-require-imports */
const { adjustWallet, creditEarning, payFromWallet, reverseEarning, walletBalance } = wallet

/** Credits and the admin debit are dated at fixed past instants, so the withdrawal assertion at a fixed instant never depends on the real clock. */
const CREDITED = new Date('2026-01-01T00:00:00Z')
const DEBITED = new Date('2026-01-02T00:00:00Z')

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0

async function makeUser(role: 'MEMBER' | 'COACH' | 'ADMIN' = 'MEMBER') {
  n += 1
  return (
    await prisma.user.create({
      data: { email: `wal-${n}-${run}@example.test`, firstName: 'U', lastName: `N${n}`, role },
      select: { id: true },
    })
  ).id
}
function emailOf(userId: string) {
  return prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true } }).then((u) => u.email as string)
}
function adjustRequest(body: unknown) {
  return new Request('http://x/api/admin/wallets', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
}
async function earn(userId: string, cents: number, walletKind: 'FIAT' | 'CRYPTO' = 'FIAT') {
  await prisma.shopSellerLedgerEntry.create({
    data: { sellerUserId: userId, kind: 'SALE', amountCents: cents, walletKind, availableAt: CREDITED },
  })
}

beforeAll(async () => {
  const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (current_database !== TEST_DB) throw new Error(`Refusing to run against ${current_database}`)
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('admin adjustments', () => {
  it('REGRESSION: a debit is taken in full, into the negative, and next earnings repay it first', async () => {
    const admin = await makeUser('ADMIN')
    const user = await makeUser('COACH')
    await earn(user, 1_000)
    const { balance } = await adjustWallet({ adminUserId: admin, userId: user, direction: 'DEBIT', amountCents: 2_500, note: 'Chargeback on order ORD-1', now: DEBITED })
    expect(balance).toMatchObject({ availableCents: -1_500, adjustedCents: 2_500 })

    // Nothing is withdrawable while the wallet is negative.
    await prisma.shopPayoutAccount.create({ data: { userId: user, stripeConnectAccountId: `acct_w_${run}_${n}`, payoutsEnabled: true } })
    // Thursday 16:30 Eastern, so the window is open and the refusal is the balance.
    const inside = new Date('2026-10-22T20:30:00Z')
    await expect(requestWithdrawal(user, null, inside)).rejects.toThrow(/nothing available/)
    await expect(requestWithdrawal(user, 1_000, inside)).rejects.toThrow(/more than your available balance/)

    // The next sale repays the debt before anything is withdrawable.
    await earn(user, 2_000)
    expect((await walletBalance(user)).availableCents).toBe(500)
  })

  it('records the reason and the admin, and refuses a missing reason or a self-adjustment', async () => {
    const admin = await makeUser('ADMIN')
    const user = await makeUser()
    await expect(adjustWallet({ adminUserId: admin, userId: user, direction: 'CREDIT', amountCents: 100, note: ' ' })).rejects.toMatchObject({ status: 400 })
    await expect(adjustWallet({ adminUserId: admin, userId: admin, direction: 'CREDIT', amountCents: 100, note: 'Goodwill credit' })).rejects.toMatchObject({ status: 409 })
    const { entryId } = await adjustWallet({ adminUserId: admin, userId: user, direction: 'CREDIT', amountCents: 300, note: 'Goodwill credit' })
    const entry = await prisma.shopSellerLedgerEntry.findUniqueOrThrow({ where: { id: entryId } })
    expect(entry).toMatchObject({ kind: 'ADMIN_CREDIT', amountCents: 300, note: 'Goodwill credit', createdByUserId: admin, walletKind: 'FIAT' })
  })
})

describe('admin wallets route', () => {
  it('only an admin may adjust a wallet, found by email', async () => {
    const coach = await makeUser('COACH')
    const user = await makeUser()
    const email = await emailOf(user)
    getServerSession.mockResolvedValue({ user: { id: coach } })
    const refused = await adminRoute.POST(adjustRequest({ email, direction: 'CREDIT', amountCents: 500, note: 'Free money please' }))
    expect(refused.status).toBe(403)
    expect((await walletBalance(user)).availableCents).toBe(0)

    const admin = await makeUser('ADMIN')
    getServerSession.mockResolvedValue({ user: { id: admin } })
    const res = await adminRoute.POST(adjustRequest({ email: email.toUpperCase(), direction: 'DEBIT', amountCents: 700, note: 'Unpaid boost invoice' }))
    expect(res.status).toBe(201)
    const body = await res.json()
    expect(body.balance.availableCents).toBe(-700)
    expect(body.history[0]).toMatchObject({ kind: 'ADMIN_DEBIT', amountCents: -700, note: 'Unpaid boost invoice' })

    const unknown = await adminRoute.GET(new Request(`http://x/api/admin/wallets?email=nobody-${run}@example.test`))
    expect(unknown.status).toBe(404)
  })
})

describe('the Earnings page wallet route', () => {
  it('returns only the wallet of the caller, with released earnings and history', async () => {
    const me = await makeUser('COACH')
    const other = await makeUser('COACH')
    await earn(me, 1_000)
    await earn(other, 9_999)
    await prisma.shopSellerLedgerEntry.create({
      data: { sellerUserId: me, kind: 'SESSION_EARNING', amountCents: 2_500, sourceRef: `escrow:w-${run}`, availableAt: new Date() },
    })
    getServerSession.mockResolvedValue({ user: { id: me } })
    const res = await walletRoute.GET()
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.balance).toMatchObject({ availableCents: 3_500, lifetimeSalesCents: 3_500 })
    expect(body.history.map((e: { kind: string }) => e.kind).sort()).toEqual(['SALE', 'SESSION_EARNING'])
    expect(body.payouts).toMatchObject({ ready: false, via: 'none' })
    expect(JSON.stringify(body)).not.toContain('acct_')
  })

  it('refuses a signed-out caller', async () => {
    getServerSession.mockResolvedValue(null)
    expect((await walletRoute.GET()).status).toBe(401)
  })
})

describe('clearing', () => {
  it('a session earning is not available until 3 days on', async () => {
    const userId = await makeUser()
    const now = new Date('2026-10-18T12:00:00.000Z')
    await prisma.$transaction((tx) =>
      creditEarning(tx, { userId, kind: 'SESSION_EARNING', amountCents: 5000, sourceRef: `escrow:t2a-${run}`, note: 'test', now })
    )
    expect((await walletBalance(userId, now)).availableCents).toBe(0)
    expect((await walletBalance(userId, new Date('2026-10-21T11:59:59.000Z'))).availableCents).toBe(0)
    expect((await walletBalance(userId, new Date('2026-10-21T12:00:00.000Z'))).availableCents).toBe(5000)
  })
})

describe('reversing an earning against the clearing window', () => {
  const credited = new Date('2026-10-18T12:00:00.000Z')
  async function credit(userId: string, ref: string) {
    await prisma.$transaction((tx) =>
      creditEarning(tx, { userId, kind: 'SERVICE_EARNING', amountCents: 5000, sourceRef: ref, note: 'test', now: credited })
    )
  }

  it('a reversal inside the window is pending with its credit: nothing available, nothing pending', async () => {
    const userId = await makeUser()
    const ref = `order:t2r1-${run}`
    await credit(userId, ref)
    const refundedAt = new Date('2026-10-19T12:00:00.000Z')
    await reverseEarning({ userId, amountCents: 5000, sourceRef: ref, note: 'refund', now: refundedAt })
    expect(await walletBalance(userId, refundedAt)).toMatchObject({ availableCents: 0, pendingCents: 0 })
    expect(await walletBalance(userId, new Date('2026-10-21T12:00:00.000Z'))).toMatchObject({ availableCents: 0, pendingCents: 0 })
  })

  it('a reversal inside the window does not hide other money the user holds', async () => {
    const userId = await makeUser()
    await earn(userId, 3000)
    const ref = `order:t2r2-${run}`
    await credit(userId, ref)
    const refundedAt = new Date('2026-10-19T12:00:00.000Z')
    await reverseEarning({ userId, amountCents: 5000, sourceRef: ref, note: 'refund', now: refundedAt })
    expect((await walletBalance(userId, refundedAt)).availableCents).toBe(3000)
  })

  it('a reversal after the credit has cleared is available at once and goes negative', async () => {
    const userId = await makeUser()
    const ref = `order:t2r3-${run}`
    await credit(userId, ref)
    const refundedAt = new Date('2026-10-22T12:00:00.000Z')
    await reverseEarning({ userId, amountCents: 5000, sourceRef: ref, note: 'refund', now: refundedAt })
    expect((await walletBalance(userId, refundedAt)).availableCents).toBe(0)
    const after = await prisma.shopSellerLedgerEntry.findFirstOrThrow({ where: { sourceRef: ref, kind: 'EARNING_REVERSAL' } })
    expect(after.availableAt.toISOString()).toBe(refundedAt.toISOString())
  })

  it('a reversal after clearing, with no other money, shows the debt as a negative available balance', async () => {
    const userId = await makeUser()
    const ref = `order:t2r4-${run}`
    await credit(userId, ref)
    // The user withdrew or spent the cleared 5000 elsewhere before the refund.
    await prisma.shopSellerLedgerEntry.create({
      data: { sellerUserId: userId, kind: 'WITHDRAWAL', amountCents: -5000, walletKind: 'FIAT', availableAt: new Date('2026-10-21T12:00:00.000Z') },
    })
    const refundedAt = new Date('2026-10-22T12:00:00.000Z')
    await reverseEarning({ userId, amountCents: 5000, sourceRef: ref, note: 'refund', now: refundedAt })
    expect((await walletBalance(userId, refundedAt)).availableCents).toBe(-5000)
  })
})

describe('paying from the wallet', () => {
  it('never takes a wallet below zero', async () => {
    const user = await makeUser()
    await earn(user, 1_000)
    expect(await payFromWallet(user, 1_500, 'Boost')).toBe(false)
    expect(await payFromWallet(user, 1_000, 'Boost')).toBe(true)
    expect(await walletBalance(user)).toMatchObject({ availableCents: 0, spentCents: 1_000 })
  })

  it('REGRESSION: two simultaneous payments cannot both spend the same money', async () => {
    const user = await makeUser()
    await earn(user, 1_000)
    const results = await Promise.all([payFromWallet(user, 1_000, 'a'), payFromWallet(user, 1_000, 'b')])
    expect(results.filter(Boolean)).toHaveLength(1)
    expect((await walletBalance(user)).availableCents).toBe(0)
  })

  it('crypto entries never count toward the fiat wallet', async () => {
    const user = await makeUser()
    await earn(user, 5_000, 'CRYPTO')
    expect((await walletBalance(user)).availableCents).toBe(0)
    expect(await payFromWallet(user, 100, 'x')).toBe(false)
  })

  it('a boost paid from the wallet draws on it', async () => {
    const user = await makeUser()
    await earn(user, 5_000)
    n += 1
    const event = await prisma.event.create({
      data: {
        title: `Event ${n}`,
        slug: `wal-ev-${n}-${run}`,
        description: 'd',
        eventType: 'COMMUNITY_EVENT',
        category: 'Community',
        startDate: new Date(Date.now() + 86_400_000),
        endDate: new Date(Date.now() + 90_000_000),
        isFree: true,
        gallery: '[]',
        status: 'PUBLISHED',
        // The boost route checks ownership, so the event has to be this
        // member's own. An events row with submittedByUserId NULL is
        // NGO-created and no member may boost it -- see the refusal below.
        submittedByUserId: user,
      },
      select: { id: true },
    })
    await prisma.boostPricing.upsert({
      where: { entityType_placement: { entityType: 'EVENT', placement: 'CATEGORY_TOP' } },
      create: { entityType: 'EVENT', placement: 'CATEGORY_TOP', priceCents: 1_200, durationDays: 7 },
      update: { priceCents: 1_200, durationDays: 7, isActive: true },
    })
    getServerSession.mockResolvedValue({ user: { id: user } })
    const res = await boostRoute.POST(
      new Request('http://x', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ entityId: event.id, entityType: 'EVENT', placement: 'CATEGORY_TOP' }),
      }) as never
    )
    expect(res.status).toBe(200)
    expect(await walletBalance(user)).toMatchObject({ availableCents: 3_800, spentCents: 1_200 })

    // REGRESSION: the same request against an NGO-created event takes nothing.
    // This route once looked the entity up by id alone, so a member with a
    // balance could spend it on the organisation's own content.
    n += 1
    const ngoEvent = await prisma.event.create({
      data: {
        title: `Event ${n}`,
        slug: `wal-ev-${n}-${run}`,
        description: 'd',
        eventType: 'COMMUNITY_EVENT',
        category: 'Community',
        startDate: new Date(Date.now() + 86_400_000),
        endDate: new Date(Date.now() + 90_000_000),
        isFree: true,
        gallery: '[]',
        status: 'PUBLISHED',
      },
      select: { id: true },
    })
    const refused = await boostRoute.POST(
      new Request('http://x', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ entityId: ngoEvent.id, entityType: 'EVENT', placement: 'CATEGORY_TOP' }),
      }) as never
    )
    expect(refused.status).toBe(404)
    expect(await walletBalance(user)).toMatchObject({ availableCents: 3_800, spentCents: 1_200 })
    expect((await prisma.event.findUniqueOrThrow({ where: { id: ngoEvent.id } })).boostedUntil).toBeNull()

    await prisma.boostPricing.deleteMany({ where: { entityType: 'EVENT', placement: 'CATEGORY_TOP' } })
  })
})

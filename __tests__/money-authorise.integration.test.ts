/**
 * @jest-environment node
 */

/**
 * Admin authorisation (money-safety core, Task 8) against a real database.
 * Pins: a named administrator authorises a payout the system has already
 * verified; nobody authorises their own withdrawal; a request that has not been
 * verified cannot be authorised (the guard that stops an authorisation skipping
 * the Stripe check); two simultaneous clicks authorise once; a rejection returns
 * the money by appending a WITHDRAWAL_RETURN entry. Every payout is produced the
 * real way: queued through requestWithdrawal, verified through
 * verifyPayoutRequest against a stubbed Stripe. Run `npm run test:db:reset` first.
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

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const { requestWithdrawal } = require('@/lib/money/requests') as typeof import('@/lib/money/requests')
const { verifyPayoutRequest } = require('@/lib/money/verification') as typeof import('@/lib/money/verification')
const { authorisePayout, rejectPayout } = require('@/lib/money/authorise') as typeof import('@/lib/money/authorise')
const { sourcesFor } = require('@/lib/money/payout-state') as typeof import('@/lib/money/payout-state')
const { sellerBalance } = require('@/lib/shop/ledger') as typeof import('@/lib/shop/ledger')
/* eslint-enable @typescript-eslint/no-require-imports */
import type { PayoutStripe } from '@/lib/shop/payouts'

const INSIDE = new Date('2026-10-22T20:30:00Z') // Thursday 16:30 Eastern, window open
const VERIFY_AT = new Date('2026-10-23T09:00:00Z')
const DECIDE_AT = new Date('2026-10-23T10:00:00Z')
/** Every test credit is dated here: a fixed past instant, so no assertion depends on the real clock. */
const CREDITED = new Date('2026-01-01T00:00:00Z')

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0

let sellerUserId: string
let adminUserId: string
let otherAdminUserId: string

async function makeUser(role: 'STAFF' | 'ADMIN') {
  n += 1
  const id = (
    await prisma.user.create({
      data: { email: `auth-${n}-${run}@example.test`, firstName: 'U', lastName: `N${n}`, role },
      select: { id: true },
    })
  ).id
  await prisma.shopPayoutAccount.create({ data: { userId: id, stripeConnectAccountId: `acct_auth_${run}_${n}`, payoutsEnabled: true } })
  return id
}

/** A real queued request, made through the real claim. */
async function queueRequest(userId: string, cents: number) {
  await prisma.shopSellerLedgerEntry.create({
    data: { sellerUserId: userId, kind: 'SALE', amountCents: cents, availableAt: CREDITED },
  })
  return requestWithdrawal(userId, cents, INSIDE)
}

const okStripe: PayoutStripe = {
  createExpressAccount: jest.fn(),
  createOnboardingLink: jest.fn(),
  retrieveAccountFlags: jest.fn().mockResolvedValue({ chargesEnabled: true, payoutsEnabled: true }),
  retrieveBalance: jest.fn().mockResolvedValue({ availableCents: 10_000_000 }),
  createTransfer: jest.fn(),
  listTransfersFor: jest.fn(),
}

/** A real VERIFIED request: queued, then verified by the real check against a stub. */
async function verifiedRequest(userId: string, cents: number) {
  const queued = await queueRequest(userId, cents)
  await expect(verifyPayoutRequest(queued.payoutId, okStripe, VERIFY_AT)).resolves.toEqual({ ok: true })
  return queued
}

const payoutOf = (id: string) => prisma.shopPayout.findUnique({ where: { id } })

beforeAll(async () => {
  const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (current_database !== TEST_DB) throw new Error(`Refusing to run against ${current_database}`)
})

beforeEach(async () => {
  sellerUserId = await makeUser('STAFF')
  adminUserId = await makeUser('ADMIN')
  otherAdminUserId = await makeUser('ADMIN')
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('the transition table behind authorisation', () => {
  // The structural guard: if an edge ever let REQUESTED reach AUTHORISED, an
  // authorisation could skip the Stripe check entirely.
  it('lets an administrator authorise only a VERIFIED payout', () => {
    expect(sourcesFor('AUTHORISED', 'ADMIN')).toEqual(['VERIFIED'])
  })
})

describe('authorisePayout', () => {
  it('authorises a verified request and names the admin', async () => {
    const { payoutId } = await verifiedRequest(sellerUserId, 20000)
    await authorisePayout(payoutId, adminUserId, DECIDE_AT)
    const payout = await payoutOf(payoutId)
    expect(payout?.status).toBe('AUTHORISED')
    expect(payout?.authorisedByUserId).toBe(adminUserId)
    expect(payout?.authorisedAt?.toISOString()).toBe(DECIDE_AT.toISOString())
  })

  // D4, the owner's call: accountability for a money decision has to name someone else.
  it('refuses an admin authorising their own withdrawal', async () => {
    const { payoutId } = await verifiedRequest(adminUserId, 20000)
    await expect(authorisePayout(payoutId, adminUserId)).rejects.toThrow(/your own/i)
    const payout = await payoutOf(payoutId)
    expect(payout?.status).toBe('VERIFIED')
    expect(payout?.authorisedByUserId).toBeNull()
  })

  it('lets a different admin authorise the first admin withdrawal', async () => {
    const { payoutId } = await verifiedRequest(adminUserId, 20000)
    await authorisePayout(payoutId, otherAdminUserId, DECIDE_AT)
    expect((await payoutOf(payoutId))?.authorisedByUserId).toBe(otherAdminUserId)
  })

  // The refusal must come from the claim's WHERE, not from an earlier incidental
  // check: the message is the claim's own, and nothing about the row changed.
  it('refuses an unverified request at the claim', async () => {
    const { payoutId } = await queueRequest(sellerUserId, 20000)
    await expect(authorisePayout(payoutId, adminUserId)).rejects.toThrow(/no longer awaiting authorisation/i)
    const payout = await payoutOf(payoutId)
    expect(payout?.status).toBe('REQUESTED')
    expect(payout?.authorisedByUserId).toBeNull()
    expect(payout?.authorisedAt).toBeNull()
  })

  it('refuses an unknown payout', async () => {
    await expect(authorisePayout('00000000-0000-4000-8000-000000000000', adminUserId)).rejects.toThrow(/not found/i)
  })

  it('authorises once under two simultaneous clicks', async () => {
    const { payoutId } = await verifiedRequest(sellerUserId, 20000)
    const results = await Promise.allSettled([
      authorisePayout(payoutId, adminUserId, DECIDE_AT),
      authorisePayout(payoutId, otherAdminUserId, DECIDE_AT),
    ])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1)
    // Exactly one named admin, and it is the one whose click succeeded.
    const winner = results[0].status === 'fulfilled' ? adminUserId : otherAdminUserId
    expect((await payoutOf(payoutId))?.authorisedByUserId).toBe(winner)
  })
})

describe('rejectPayout', () => {
  it('returns the money to the balance on a rejection', async () => {
    const { payoutId } = await verifiedRequest(sellerUserId, 20000)
    expect((await sellerBalance(sellerUserId, DECIDE_AT)).availableCents).toBe(0)
    await rejectPayout(payoutId, adminUserId, 'balance disputed', DECIDE_AT)
    expect((await sellerBalance(sellerUserId, DECIDE_AT)).availableCents).toBe(20000)

    const payout = await payoutOf(payoutId)
    expect(payout?.status).toBe('REJECTED')
    expect(payout?.rejectedByUserId).toBe(adminUserId)
    expect(payout?.rejectedAt?.toISOString()).toBe(DECIDE_AT.toISOString())

    // Append-only: the original debit stands and the return is a new opposite entry.
    const entries = await prisma.shopSellerLedgerEntry.findMany({ where: { payoutId }, orderBy: { createdAt: 'asc' } })
    expect(entries.map((e) => [e.kind, e.amountCents])).toEqual([
      ['WITHDRAWAL', -20000],
      ['WITHDRAWAL_RETURN', 20000],
    ])
    expect(entries[1].createdByUserId).toBe(adminUserId)
    expect(entries[1].note).toBe('balance disputed')
  })

  it('can reject a request that was never verified', async () => {
    const { payoutId } = await queueRequest(sellerUserId, 20000)
    await rejectPayout(payoutId, adminUserId, 'seller asked us to cancel', DECIDE_AT)
    expect((await payoutOf(payoutId))?.status).toBe('REJECTED')
    expect((await sellerBalance(sellerUserId, DECIDE_AT)).availableCents).toBe(20000)
  })

  it('returns the money once under two simultaneous rejections', async () => {
    const { payoutId } = await verifiedRequest(sellerUserId, 20000)
    const results = await Promise.allSettled([
      rejectPayout(payoutId, adminUserId, 'balance disputed', DECIDE_AT),
      rejectPayout(payoutId, otherAdminUserId, 'balance disputed', DECIDE_AT),
    ])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect((await sellerBalance(sellerUserId, DECIDE_AT)).availableCents).toBe(20000)
  })

  /**
   * The route back for a payout the Friday run can never pay: a refund landing
   * after the request leaves the seller's balance short, the run counts it
   * payoutsStale week after week, and only a rejection returns the money. The
   * edge is AUTHORISED -> REJECTED (ADMIN) in payout-state.ts.
   */
  it('can reject an authorised payout and return the money', async () => {
    const authorised = await verifiedRequest(sellerUserId, 20000)
    await authorisePayout(authorised.payoutId, adminUserId, DECIDE_AT)
    expect((await sellerBalance(sellerUserId, DECIDE_AT)).availableCents).toBe(0)

    await rejectPayout(authorised.payoutId, otherAdminUserId, 'the balance no longer covers it', DECIDE_AT)

    expect((await payoutOf(authorised.payoutId))?.status).toBe('REJECTED')
    expect((await sellerBalance(sellerUserId, DECIDE_AT)).availableCents).toBe(20000)
    const entries = await prisma.shopSellerLedgerEntry.findMany({ where: { payoutId: authorised.payoutId }, orderBy: { createdAt: 'asc' } })
    expect(entries.map((e) => [e.kind, e.amountCents])).toEqual([
      ['WITHDRAWAL', -20000],
      ['WITHDRAWAL_RETURN', 20000],
    ])
  })

  it('returns the money once under two simultaneous rejections of an authorised payout', async () => {
    const authorised = await verifiedRequest(sellerUserId, 20000)
    await authorisePayout(authorised.payoutId, adminUserId, DECIDE_AT)
    const results = await Promise.allSettled([
      rejectPayout(authorised.payoutId, adminUserId, 'the balance no longer covers it', DECIDE_AT),
      rejectPayout(authorised.payoutId, otherAdminUserId, 'the balance no longer covers it', DECIDE_AT),
    ])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect((await sellerBalance(sellerUserId, DECIDE_AT)).availableCents).toBe(20000)
  })

  it('cannot authorise a rejected payout', async () => {
    const seller2 = await makeUser('STAFF')
    const rejected = await verifiedRequest(seller2, 20000)
    await rejectPayout(rejected.payoutId, adminUserId, 'balance disputed', DECIDE_AT)
    await expect(authorisePayout(rejected.payoutId, otherAdminUserId, DECIDE_AT)).rejects.toThrow()
    expect((await payoutOf(rejected.payoutId))?.status).toBe('REJECTED')
    // Only the first rejection returned money.
    expect((await sellerBalance(seller2, DECIDE_AT)).availableCents).toBe(20000)
  })

  // The ledger note holds 300 characters and there is no other home for the
  // reason, so a longer one is refused outright rather than cut short.
  it('refuses a reason longer than 300 characters and changes nothing', async () => {
    const { payoutId } = await verifiedRequest(sellerUserId, 20000)
    await expect(rejectPayout(payoutId, adminUserId, 'x'.repeat(301), DECIDE_AT)).rejects.toThrow(/300/)
    expect((await payoutOf(payoutId))?.status).toBe('VERIFIED')
    const entries = await prisma.shopSellerLedgerEntry.findMany({ where: { payoutId } })
    expect(entries.map((e) => e.kind)).toEqual(['WITHDRAWAL'])
  })

  it('accepts a reason of exactly 300 characters and keeps all of it', async () => {
    const { payoutId } = await verifiedRequest(sellerUserId, 20000)
    const reason = 'y'.repeat(300)
    await rejectPayout(payoutId, adminUserId, reason, DECIDE_AT)
    const returned = await prisma.shopSellerLedgerEntry.findFirst({ where: { payoutId, kind: 'WITHDRAWAL_RETURN' } })
    expect(returned?.note).toBe(reason)
  })

  it('refuses an unknown payout', async () => {
    await expect(rejectPayout('00000000-0000-4000-8000-000000000000', adminUserId, 'balance disputed')).rejects.toThrow(/not found/i)
  })
})

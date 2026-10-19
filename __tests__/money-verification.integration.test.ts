/**
 * @jest-environment node
 */

/**
 * Automatic Stripe verification (money-safety core, Task 7) against a real
 * database. Pins: a queued request whose connected account can receive a
 * transfer and whose platform balance covers it becomes VERIFIED; a refusal
 * leaves it REQUESTED with the reason recorded; an already verified request
 * costs no second Stripe call. Stripe is a stub: the live client is never
 * reached. Run `npm run test:db:reset` first.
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
/* eslint-enable @typescript-eslint/no-require-imports */
import type { PayoutStripe } from '@/lib/shop/payouts'

const INSIDE = new Date('2026-10-22T20:30:00Z') // Thursday 16:30 Eastern, window open
const VERIFY_AT = new Date('2026-10-23T09:00:00Z')
/** Every test credit is dated here: a fixed past instant, so no assertion depends on the real clock. */
const CREDITED = new Date('2026-01-01T00:00:00Z')

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0

let sellerUserId: string

async function makeSeller() {
  n += 1
  const id = (
    await prisma.user.create({
      data: { email: `ver-${n}-${run}@example.test`, firstName: 'U', lastName: `N${n}`, role: 'STAFF' },
      select: { id: true },
    })
  ).id
  await prisma.shopPayoutAccount.create({ data: { userId: id, stripeConnectAccountId: `acct_ver_${run}_${n}`, payoutsEnabled: true } })
  return id
}

/** A real queued request, made through the real claim. */
async function queueRequest(userId: string, cents: number) {
  await prisma.shopSellerLedgerEntry.create({
    data: { sellerUserId: userId, kind: 'SALE', amountCents: cents, availableAt: CREDITED },
  })
  return requestWithdrawal(userId, cents, INSIDE)
}

function stub(opts: { payoutsEnabled: boolean; availableCents: number }) {
  return {
    createExpressAccount: jest.fn(),
    createOnboardingLink: jest.fn(),
    retrieveAccountFlags: jest.fn().mockResolvedValue({ chargesEnabled: true, payoutsEnabled: opts.payoutsEnabled }),
    retrieveBalance: jest.fn().mockResolvedValue({ availableCents: opts.availableCents }),
    createTransfer: jest.fn(),
    listTransfersFor: jest.fn(),
  } satisfies Record<keyof PayoutStripe, jest.Mock>
}

const payoutOf = (id: string) => prisma.shopPayout.findUnique({ where: { id } })

beforeAll(async () => {
  const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (current_database !== TEST_DB) throw new Error(`Refusing to run against ${current_database}`)
})

beforeEach(async () => {
  sellerUserId = await makeSeller()
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('verifyPayoutRequest', () => {
  it('verifies a request whose account is enabled and balance covers it', async () => {
    const { payoutId } = await queueRequest(sellerUserId, 20000)
    const stripeApi = stub({ payoutsEnabled: true, availableCents: 50000 })
    await expect(verifyPayoutRequest(payoutId, stripeApi, VERIFY_AT)).resolves.toEqual({ ok: true })
    const payout = await payoutOf(payoutId)
    expect(payout?.status).toBe('VERIFIED')
    expect(payout?.verifiedAt?.toISOString()).toBe(VERIFY_AT.toISOString())
    expect(payout?.verificationFailureReason).toBeNull()
    // The check is made against the account the money would go to.
    expect(stripeApi.retrieveAccountFlags).toHaveBeenCalledWith(payout?.destinationAccountId)
    expect(stripeApi.createTransfer).not.toHaveBeenCalled()
  })

  it('refuses when Stripe has not enabled payouts on the account', async () => {
    const { payoutId } = await queueRequest(sellerUserId, 20000)
    const res = await verifyPayoutRequest(payoutId, stub({ payoutsEnabled: false, availableCents: 50000 }))
    expect(res).toEqual({ ok: false, reason: expect.stringMatching(/payouts/i) })
    const payout = await payoutOf(payoutId)
    expect(payout?.status).toBe('REQUESTED')
    expect(payout?.verificationFailureReason).toMatch(/payouts/i)
    expect(payout?.verifiedAt).toBeNull()
  })

  it('refuses when the platform balance cannot cover the amount', async () => {
    const { payoutId } = await queueRequest(sellerUserId, 20000)
    const res = await verifyPayoutRequest(payoutId, stub({ payoutsEnabled: true, availableCents: 100 }))
    expect(res.ok).toBe(false)
    const payout = await payoutOf(payoutId)
    expect(payout?.status).toBe('REQUESTED')
    expect(payout?.verificationFailureReason).toMatch(/balance/i)
  })

  it('does not re-verify an already verified request', async () => {
    const { payoutId } = await queueRequest(sellerUserId, 20000)
    const stripeApi = stub({ payoutsEnabled: true, availableCents: 50000 })
    await verifyPayoutRequest(payoutId, stripeApi)
    await verifyPayoutRequest(payoutId, stripeApi)
    expect(stripeApi.retrieveBalance).toHaveBeenCalledTimes(1)
    expect(stripeApi.retrieveAccountFlags).toHaveBeenCalledTimes(1)
  })

  it('spends no Stripe call when the payout account is no longer ready locally', async () => {
    const { payoutId } = await queueRequest(sellerUserId, 20000)
    await prisma.shopPayoutAccount.update({ where: { userId: sellerUserId }, data: { payoutsEnabled: false } })
    const stripeApi = stub({ payoutsEnabled: true, availableCents: 50000 })
    const res = await verifyPayoutRequest(payoutId, stripeApi)
    expect(res).toEqual({ ok: false, reason: expect.stringMatching(/payouts/i) })
    expect(stripeApi.retrieveAccountFlags).not.toHaveBeenCalled()
    expect(stripeApi.retrieveBalance).not.toHaveBeenCalled()
    expect((await payoutOf(payoutId))?.status).toBe('REQUESTED')
  })

  it('leaves the request REQUESTED and records why when Stripe cannot be reached', async () => {
    const { payoutId } = await queueRequest(sellerUserId, 20000)
    const stripeApi = stub({ payoutsEnabled: true, availableCents: 50000 })
    stripeApi.retrieveBalance.mockRejectedValue(new Error('socket hang up'))
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const res = await verifyPayoutRequest(payoutId, stripeApi)
      expect(res).toEqual({ ok: false, reason: expect.stringMatching(/stripe/i) })
      const payout = await payoutOf(payoutId)
      expect(payout?.status).toBe('REQUESTED')
      expect(payout?.verificationFailureReason).toMatch(/stripe/i)
      // The cause is never lost: a permanent fault must not look like a transient outage.
      expect(logged).toHaveBeenCalledTimes(1)
      const [prefix, loggedError] = logged.mock.calls[0]
      expect(String(prefix)).toMatch(/verif/i)
      expect(String(prefix)).toContain(payoutId)
      expect(loggedError).toMatchObject({ message: 'socket hang up' })
    } finally {
      logged.mockRestore()
    }
  })

  it('refuses when the seller changed their payout account after the request was made', async () => {
    const { payoutId } = await queueRequest(sellerUserId, 20000)
    await prisma.shopPayoutAccount.update({ where: { userId: sellerUserId }, data: { stripeConnectAccountId: `acct_ver_changed_${run}` } })
    const stripeApi = stub({ payoutsEnabled: true, availableCents: 50000 })
    const res = await verifyPayoutRequest(payoutId, stripeApi)
    expect(res).toEqual({ ok: false, reason: expect.stringMatching(/changed/i) })
    // Its own reason: not the generic "payouts not enabled" one.
    expect(res.ok === false && res.reason).not.toMatch(/not enabled/i)
    expect(stripeApi.retrieveAccountFlags).not.toHaveBeenCalled()
    expect(stripeApi.retrieveBalance).not.toHaveBeenCalled()
    const payout = await payoutOf(payoutId)
    expect(payout?.status).toBe('REQUESTED')
    expect(payout?.verifiedAt).toBeNull()
    expect(payout?.verificationFailureReason).toMatch(/changed/i)
  })

  it('does not verify a request that is not awaiting verification', async () => {
    const { payoutId } = await queueRequest(sellerUserId, 20000)
    await prisma.shopPayout.update({ where: { id: payoutId }, data: { status: 'REJECTED' } })
    const stripeApi = stub({ payoutsEnabled: true, availableCents: 50000 })
    const res = await verifyPayoutRequest(payoutId, stripeApi)
    expect(res.ok).toBe(false)
    expect(stripeApi.retrieveBalance).not.toHaveBeenCalled()
    expect((await payoutOf(payoutId))?.status).toBe('REJECTED')
  })

  it('reports an unknown payout without calling Stripe', async () => {
    const stripeApi = stub({ payoutsEnabled: true, availableCents: 50000 })
    const res = await verifyPayoutRequest('00000000-0000-4000-8000-000000000000', stripeApi)
    expect(res.ok).toBe(false)
    expect(stripeApi.retrieveBalance).not.toHaveBeenCalled()
  })
})

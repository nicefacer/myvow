/**
 * @jest-environment node
 */

/**
 * The Friday run (money-safety core, Task 9) against a real database. This is
 * the only code that moves money out of MyVow to a seller, so it pins:
 *   - refunds settle before anybody is paid, and a failed refund phase pays
 *     nobody;
 *   - only AUTHORISED payouts transfer, in queue order (queuedAt, then id),
 *     observed through the order of createTransfer calls;
 *   - two re-checks before each transfer: the SELLER's ledger balance (a refund
 *     may have landed since verification) and the PLATFORM's Stripe balance
 *     (several authorised payouts can together exceed it). Either failing leaves
 *     the payout AUTHORISED; neither is a FAILED payout;
 *   - a Stripe refusal marks FAILED and appends a WITHDRAWAL_RETURN entry, once;
 *     an outcome we cannot read (Stripe unreachable) is NOT a refusal;
 *   - the idempotency key, the PAID row, a replayed run, and two simultaneous
 *     runs each pay exactly once.
 *   - a transfer Stripe already made for a payout (its response was lost, and the
 *     24 hour idempotency key has expired by the next weekly run) is recorded,
 *     never sent again;
 * Every payout is produced the real way: queued through requestWithdrawal,
 * verified through verifyPayoutRequest, authorised through authorisePayout.
 * Stripe is a stub. Run `npm run test:db:reset` first.
 */
export {}

// The first hook of the first suite to load pays Next's cold-start cost (the
// route suite before this one takes over 20 seconds doing the same), which
// exceeds jest's 5000 ms default. A hook timeout here reads like a money bug.
jest.setTimeout(30_000)

const TEST_DB = 'myvow_test'
function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set; cannot derive the test database URL.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}
process.env.DATABASE_URL = testDatabaseUrl()

// Wraps the REAL refund phase so the run's wiring is exercised, while letting a
// test observe when the phase starts and ends and make it fail. The delay makes
// the end of the phase later than any transfer that is not waiting for it.
const mockPhaseLog: string[] = []
const mockRefundPhase = { fail: false }
jest.mock('@/lib/money/refund-settlement', () => {
  const actual = jest.requireActual('@/lib/money/refund-settlement')
  return {
    ...actual,
    settleRefunds: async (...args: unknown[]) => {
      mockPhaseLog.push('refunds:start')
      await new Promise((resolve) => setTimeout(resolve, 25))
      if (mockRefundPhase.fail) throw new Error('refund phase failed')
      const settled = await actual.settleRefunds(...args)
      mockPhaseLog.push('refunds:end')
      return settled
    },
  }
})

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const { requestWithdrawal } = require('@/lib/money/requests') as typeof import('@/lib/money/requests')
const { verifyPayoutRequest } = require('@/lib/money/verification') as typeof import('@/lib/money/verification')
const { authorisePayout } = require('@/lib/money/authorise') as typeof import('@/lib/money/authorise')
const { sourcesFor } = require('@/lib/money/payout-state') as typeof import('@/lib/money/payout-state')
const { runFridaySettlement, fridayRunLimit } = require('@/lib/money/friday-run') as typeof import('@/lib/money/friday-run')
const { sellerBalance } = require('@/lib/shop/ledger') as typeof import('@/lib/shop/ledger')
const { reverseEarning } = require('@/lib/wallet/wallet') as typeof import('@/lib/wallet/wallet')
/* eslint-enable @typescript-eslint/no-require-imports */
import type { PayoutStripe } from '@/lib/shop/payouts'

const INSIDE = new Date('2026-10-22T20:30:00Z') // Thursday 16:30 Eastern, window open
const VERIFY_AT = new Date('2026-10-23T09:00:00Z')
const AUTHORISE_AT = new Date('2026-10-23T10:00:00Z')
const FRIDAY = new Date('2026-10-23T14:00:00Z') // the run
/** Every test credit is dated here: a fixed past instant, so no assertion depends on the real clock. */
const CREDITED = new Date('2026-01-01T00:00:00Z')

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0
let transferSeq = 0

let adminUserId: string

async function makeSeller() {
  n += 1
  const id = (
    await prisma.user.create({
      data: { email: `fri-${n}-${run}@example.test`, firstName: 'U', lastName: `N${n}`, role: 'STAFF' },
      select: { id: true },
    })
  ).id
  await prisma.shopPayoutAccount.create({ data: { userId: id, stripeConnectAccountId: `acct_fri_${run}_${n}`, payoutsEnabled: true } })
  return id
}

type Stub = { [K in keyof PayoutStripe]: jest.Mock }

/** A Stripe stub whose platform balance is a number the test can read and move. */
function makeStripe(platformCents = 10_000_000) {
  const state = { platformCents }
  const stripe: Stub = {
    createExpressAccount: jest.fn(),
    createOnboardingLink: jest.fn(),
    retrieveAccountFlags: jest.fn().mockResolvedValue({ chargesEnabled: true, payoutsEnabled: true }),
    retrieveBalance: jest.fn(async () => ({ availableCents: state.platformCents })),
    createTransfer: jest.fn(async (params: { amount: number }) => {
      state.platformCents -= params.amount
      // stripeTransferId is unique, so ids must not repeat across stubs.
      transferSeq += 1
      return { id: `tr_${run}_${transferSeq}` }
    }),
    // Stripe has no transfer for a payout unless a test says it made one.
    listTransfersFor: jest.fn().mockResolvedValue([]),
  }
  return { stripe, state }
}

/** What Stripe sends when it refuses a request: a 4xx with a type. */
function stripeRefusal(message: string) {
  return Object.assign(new Error(message), { type: 'StripeInvalidRequestError', statusCode: 400 })
}

/** A real AUTHORISED payout: queued, verified, and authorised through the real paths. */
async function authorisedRequest(sellerUserId: string, cents: number, queuedAt: Date = INSIDE) {
  await prisma.shopSellerLedgerEntry.create({
    data: { sellerUserId, kind: 'SALE', amountCents: cents, availableAt: CREDITED },
  })
  const queued = await requestWithdrawal(sellerUserId, cents, queuedAt)
  const { stripe } = makeStripe()
  await expect(verifyPayoutRequest(queued.payoutId, stripe, VERIFY_AT)).resolves.toEqual({ ok: true })
  await authorisePayout(queued.payoutId, adminUserId, AUTHORISE_AT)
  return queued
}

async function queueRequest(sellerUserId: string, cents: number) {
  await prisma.shopSellerLedgerEntry.create({
    data: { sellerUserId, kind: 'SALE', amountCents: cents, availableAt: CREDITED },
  })
  return requestWithdrawal(sellerUserId, cents, INSIDE)
}

const payoutOf = (id: string) => prisma.shopPayout.findUnique({ where: { id } })
const returnsOf = (payoutId: string) => prisma.shopSellerLedgerEntry.findMany({ where: { payoutId, kind: 'WITHDRAWAL_RETURN' } })
const transferredPayoutIds = (stripe: Stub) => stripe.createTransfer.mock.calls.map((c) => c[0].metadata.payoutId as string)

beforeAll(async () => {
  const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (current_database !== TEST_DB) throw new Error(`Refusing to run against ${current_database}`)
})

/**
 * The run pays EVERY authorised payout and has no seller filter (nor should it),
 * so an aggregate assertion (the limit, the counters) needs an empty queue.
 * Payouts other suites, or an earlier run of this one, left AUTHORISED are
 * therefore taken out of it -- by the one legal way out the state machine has
 * besides PAID, and exactly as the run itself records a refusal: AUTHORISED ->
 * FAILED (the WHERE names sourcesFor, never a literal) with the money returned as
 * a new WITHDRAWAL_RETURN entry. Writing REJECTED would be an edge that does not
 * exist, and FAILED without the return would be a FAILED payout whose money never
 * came back.
 */
async function emptyTheQueue() {
  const waiting = await prisma.shopPayout.findMany({
    where: { status: { in: sourcesFor('PAID', 'SYSTEM') } },
    select: { id: true, sellerUserId: true, amountCents: true },
  })
  for (const payout of waiting) {
    await prisma.$transaction(async (tx) => {
      const moved = await tx.shopPayout.updateMany({
        where: { id: payout.id, status: { in: sourcesFor('FAILED', 'SYSTEM') } },
        data: { status: 'FAILED', failureReason: 'Retired by the Friday run test suite.' },
      })
      if (moved.count === 0) return
      await tx.shopSellerLedgerEntry.create({
        data: {
          sellerUserId: payout.sellerUserId,
          kind: 'WITHDRAWAL_RETURN',
          amountCents: payout.amountCents,
          payoutId: payout.id,
          availableAt: CREDITED,
          note: 'Retired by the Friday run test suite.',
        },
      })
    })
  }
}

beforeEach(async () => {
  await emptyTheQueue()
  mockPhaseLog.length = 0
  mockRefundPhase.fail = false
  n += 1
  adminUserId = (
    await prisma.user.create({
      data: { email: `fri-admin-${n}-${run}@example.test`, firstName: 'A', lastName: 'D', role: 'ADMIN' },
      select: { id: true },
    })
  ).id
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('the order of the run', () => {
  // The spec's hard requirement: money owed back to buyers is settled before
  // any seller is paid. The refund phase is currently empty (refunds are
  // immediate; the queued kind arrives in a later phase), so the ordering is
  // pinned by observing the phases themselves, not by mocking a refund.
  it('settles refunds before it pays anybody', async () => {
    const seller = await makeSeller()
    await authorisedRequest(seller, 20000)
    const { stripe } = makeStripe()
    stripe.createTransfer.mockImplementation(async () => {
      mockPhaseLog.push('transfer')
      transferSeq += 1
      return { id: `tr_${run}_${transferSeq}` }
    })

    const result = await runFridaySettlement(stripe, { now: FRIDAY })

    expect(mockPhaseLog).toEqual(['refunds:start', 'refunds:end', 'transfer'])
    expect(result.refundsSettled).toBe(0)
    expect(result.payoutsPaid).toBe(1)
  })

  it('pays nobody when the refund phase fails', async () => {
    const seller = await makeSeller()
    const { payoutId } = await authorisedRequest(seller, 20000)
    const { stripe } = makeStripe()
    mockRefundPhase.fail = true

    await expect(runFridaySettlement(stripe, { now: FRIDAY })).rejects.toThrow('refund phase failed')

    expect(stripe.createTransfer).not.toHaveBeenCalled()
    expect((await payoutOf(payoutId))?.status).toBe('AUTHORISED')
  })
})

describe('which payouts transfer', () => {
  it('transfers only authorised payouts', async () => {
    const sellerA = await makeSeller()
    const sellerB = await makeSeller()
    const sellerC = await makeSeller()
    const requested = await queueRequest(sellerA, 20000)
    const authorised = await authorisedRequest(sellerB, 20000)
    const verified = await queueRequest(sellerC, 20000)
    const { stripe } = makeStripe()
    await verifyPayoutRequest(verified.payoutId, stripe, VERIFY_AT)
    stripe.retrieveBalance.mockClear()

    const result = await runFridaySettlement(stripe, { now: FRIDAY })

    expect(result).toMatchObject({ payoutsPaid: 1, payoutsFailed: 0, payoutsStale: 0 })
    expect(transferredPayoutIds(stripe)).toEqual([authorised.payoutId])
    expect((await payoutOf(authorised.payoutId))?.status).toBe('PAID')
    expect((await payoutOf(requested.payoutId))?.status).toBe('REQUESTED')
    expect((await payoutOf(verified.payoutId))?.status).toBe('VERIFIED')
  })

  // The queue order is deliberately NOT the creation order and not the id
  // order: the later requests are created first.
  it('pays in queue order, first come first served', async () => {
    const [a, b, c] = [await makeSeller(), await makeSeller(), await makeSeller()]
    const second = await authorisedRequest(b, 20000, new Date('2026-10-22T21:00:00Z'))
    const third = await authorisedRequest(c, 20000, new Date('2026-10-22T22:00:00Z'))
    const first = await authorisedRequest(a, 20000, new Date('2026-10-22T20:00:00Z'))
    const { stripe } = makeStripe()

    await runFridaySettlement(stripe, { now: FRIDAY })

    expect(transferredPayoutIds(stripe)).toEqual([first.payoutId, second.payoutId, third.payoutId])
  })

  it('breaks a queuedAt tie by id, so the order is total', async () => {
    const [a, b] = [await makeSeller(), await makeSeller()]
    const x = await authorisedRequest(a, 20000, INSIDE)
    const y = await authorisedRequest(b, 20000, INSIDE)
    const { stripe } = makeStripe()

    await runFridaySettlement(stripe, { now: FRIDAY })

    expect(transferredPayoutIds(stripe)).toEqual([x.payoutId, y.payoutId].sort())
  })

  it('stops at the limit and leaves the rest, still in order, for the next run', async () => {
    const [a, b, c] = [await makeSeller(), await makeSeller(), await makeSeller()]
    const third = await authorisedRequest(c, 20000, new Date('2026-10-22T22:00:00Z'))
    const first = await authorisedRequest(a, 20000, new Date('2026-10-22T20:00:00Z'))
    const second = await authorisedRequest(b, 20000, new Date('2026-10-22T21:00:00Z'))
    const { stripe } = makeStripe()

    const result = await runFridaySettlement(stripe, { now: FRIDAY, limit: 2 })
    expect(result.payoutsPaid).toBe(2)
    expect(transferredPayoutIds(stripe)).toEqual([first.payoutId, second.payoutId])
    expect((await payoutOf(third.payoutId))?.status).toBe('AUTHORISED')

    await runFridaySettlement(stripe, { now: FRIDAY, limit: 2 })
    expect(transferredPayoutIds(stripe)).toEqual([first.payoutId, second.payoutId, third.payoutId])
  })
})

describe('what a transfer is, and what it leaves behind', () => {
  it('sends the stored amount to the stored account under the existing idempotency key, and records PAID', async () => {
    const seller = await makeSeller()
    const { payoutId } = await authorisedRequest(seller, 20000)
    const before = await payoutOf(payoutId)
    const { stripe } = makeStripe()

    await runFridaySettlement(stripe, { now: FRIDAY })

    expect(stripe.createTransfer).toHaveBeenCalledTimes(1)
    const [params, key] = stripe.createTransfer.mock.calls[0]
    expect(params).toEqual({
      amount: 20000,
      currency: 'usd',
      destination: before?.destinationAccountId,
      metadata: { type: 'shop_withdrawal', payoutId },
    })
    // Stripe deduplicates on this exact format; changing it would break the
    // guarantee for any payout already attempted.
    expect(key).toBe(`shop-withdrawal-${payoutId}`)

    const after = await payoutOf(payoutId)
    expect(after?.status).toBe('PAID')
    expect(after?.stripeTransferId).toMatch(/^tr_/)
    expect(after?.paidAt?.toISOString()).toBe(FRIDAY.toISOString())
    // The debit was written at request time; paying adds nothing to the ledger.
    expect(await returnsOf(payoutId)).toHaveLength(0)
    expect((await sellerBalance(seller, FRIDAY)).availableCents).toBe(0)
  })

  it('is idempotent across two runs', async () => {
    const seller = await makeSeller()
    await authorisedRequest(seller, 20000)
    const { stripe } = makeStripe()

    const first = await runFridaySettlement(stripe, { now: FRIDAY })
    const second = await runFridaySettlement(stripe, { now: FRIDAY })

    expect(first.payoutsPaid).toBe(1)
    expect(second).toEqual({ refundsSettled: 0, payoutsPaid: 0, payoutsFailed: 0, payoutsStale: 0, payoutsDeferred: 0 })
    expect(stripe.createTransfer).toHaveBeenCalledTimes(1)
  })

  it('pays once when two runs overlap', async () => {
    const seller = await makeSeller()
    const { payoutId } = await authorisedRequest(seller, 20000)
    const { stripe } = makeStripe()
    stripe.createTransfer.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100))
      transferSeq += 1
      return { id: `tr_${run}_${transferSeq}` }
    })

    const [a, b] = await Promise.all([runFridaySettlement(stripe, { now: FRIDAY }), runFridaySettlement(stripe, { now: FRIDAY })])

    expect(stripe.createTransfer).toHaveBeenCalledTimes(1)
    expect(a.payoutsPaid + b.payoutsPaid).toBe(1)
    expect((await payoutOf(payoutId))?.status).toBe('PAID')
  })
})

// Review Focus 2: verification ran days ago. A refund can land between then and Friday.
describe('the seller balance re-check', () => {
  it('skips an authorised payout the balance no longer covers', async () => {
    const seller = await makeSeller()
    const { payoutId } = await authorisedRequest(seller, 20000)
    await reverseEarning({ userId: seller, amountCents: 20000, sourceRef: `refund:${run}:1`, note: 'refund', now: AUTHORISE_AT })
    const { stripe } = makeStripe()

    const result = await runFridaySettlement(stripe, { now: FRIDAY })

    expect(result).toMatchObject({ payoutsPaid: 0, payoutsFailed: 0, payoutsStale: 1, payoutsDeferred: 0 })
    expect(stripe.createTransfer).not.toHaveBeenCalled()
    // Not FAILED: nothing was refused and nothing is returned. It waits for a person.
    expect((await payoutOf(payoutId))?.status).toBe('AUTHORISED')
    expect(await returnsOf(payoutId)).toHaveLength(0)
  })

  it('does not ask Stripe about the platform balance for a payout it already knows is stale', async () => {
    const seller = await makeSeller()
    await authorisedRequest(seller, 20000)
    await reverseEarning({ userId: seller, amountCents: 20000, sourceRef: `refund:${run}:2`, note: 'refund', now: AUTHORISE_AT })
    const { stripe } = makeStripe()

    await runFridaySettlement(stripe, { now: FRIDAY })

    expect(stripe.retrieveBalance).not.toHaveBeenCalled()
  })

  it('pays when a refund landed but the balance still covers it', async () => {
    const seller = await makeSeller()
    await prisma.shopSellerLedgerEntry.create({ data: { sellerUserId: seller, kind: 'SALE', amountCents: 5000, availableAt: CREDITED } })
    const { payoutId } = await authorisedRequest(seller, 20000)
    await reverseEarning({ userId: seller, amountCents: 5000, sourceRef: `refund:${run}:3`, note: 'refund', now: AUTHORISE_AT })
    const { stripe } = makeStripe()

    const result = await runFridaySettlement(stripe, { now: FRIDAY })

    expect(result.payoutsPaid).toBe(1)
    expect((await payoutOf(payoutId))?.status).toBe('PAID')
  })

  it('pays the rest of the queue when one payout is stale', async () => {
    const [a, b] = [await makeSeller(), await makeSeller()]
    const stale = await authorisedRequest(a, 20000, new Date('2026-10-22T20:00:00Z'))
    const fine = await authorisedRequest(b, 20000, new Date('2026-10-22T21:00:00Z'))
    await reverseEarning({ userId: a, amountCents: 20000, sourceRef: `refund:${run}:4`, note: 'refund', now: AUTHORISE_AT })
    const { stripe } = makeStripe()

    const result = await runFridaySettlement(stripe, { now: FRIDAY })

    expect(result).toMatchObject({ payoutsPaid: 1, payoutsStale: 1 })
    expect(transferredPayoutIds(stripe)).toEqual([fine.payoutId])
    expect((await payoutOf(stale.payoutId))?.status).toBe('AUTHORISED')
  })
})

describe('the platform balance re-check', () => {
  // Verification compared the platform balance to ONE payout. Authorised payouts
  // can together exceed it, so it is read again before every transfer.
  it('defers a payout the platform balance cannot cover, without failing it or returning the money', async () => {
    const seller = await makeSeller()
    const { payoutId } = await authorisedRequest(seller, 20000)
    const { stripe } = makeStripe(19_999)

    const result = await runFridaySettlement(stripe, { now: FRIDAY })

    expect(result).toMatchObject({ payoutsPaid: 0, payoutsFailed: 0, payoutsStale: 0, payoutsDeferred: 1 })
    expect(stripe.createTransfer).not.toHaveBeenCalled()
    expect((await payoutOf(payoutId))?.status).toBe('AUTHORISED')
    expect(await returnsOf(payoutId)).toHaveLength(0)
    expect((await sellerBalance(seller, FRIDAY)).availableCents).toBe(0)
  })

  it('pays exactly the balance, to the cent', async () => {
    const seller = await makeSeller()
    await authorisedRequest(seller, 20000)
    const { stripe } = makeStripe(20_000)

    expect((await runFridaySettlement(stripe, { now: FRIDAY })).payoutsPaid).toBe(1)
  })

  it('re-reads the balance before each transfer, so authorised payouts cannot jointly overdraw it', async () => {
    const [a, b] = [await makeSeller(), await makeSeller()]
    const first = await authorisedRequest(a, 20000, new Date('2026-10-22T20:00:00Z'))
    const second = await authorisedRequest(b, 20000, new Date('2026-10-22T21:00:00Z'))
    // Each payout alone is covered (it was verified); together they are not.
    const { stripe, state } = makeStripe(30_000)

    const result = await runFridaySettlement(stripe, { now: FRIDAY })

    expect(result).toMatchObject({ payoutsPaid: 1, payoutsDeferred: 1, payoutsFailed: 0 })
    expect(transferredPayoutIds(stripe)).toEqual([first.payoutId])
    expect((await payoutOf(second.payoutId))?.status).toBe('AUTHORISED')

    // Topped up, the next run pays the deferred one: the queue was kept intact.
    state.platformCents = 20_000
    const next = await runFridaySettlement(stripe, { now: FRIDAY })
    expect(next.payoutsPaid).toBe(1)
    expect(transferredPayoutIds(stripe)).toEqual([first.payoutId, second.payoutId])
  })

  it('defers rather than fails when the balance cannot be read', async () => {
    const seller = await makeSeller()
    const { payoutId } = await authorisedRequest(seller, 20000)
    const { stripe } = makeStripe()
    stripe.retrieveBalance.mockRejectedValue(new Error('stripe is down'))
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined)

    const result = await runFridaySettlement(stripe, { now: FRIDAY })

    expect(result).toMatchObject({ payoutsPaid: 0, payoutsFailed: 0, payoutsDeferred: 1 })
    expect(stripe.createTransfer).not.toHaveBeenCalled()
    expect((await payoutOf(payoutId))?.status).toBe('AUTHORISED')
    // The cause is logged, never swallowed.
    expect(log).toHaveBeenCalledWith(expect.stringContaining(payoutId), expect.objectContaining({ message: 'stripe is down' }))
    log.mockRestore()
  })
})

describe('when Stripe refuses the transfer', () => {
  it('returns the money and marks FAILED', async () => {
    const seller = await makeSeller()
    const { payoutId } = await authorisedRequest(seller, 20000)
    expect((await sellerBalance(seller, FRIDAY)).availableCents).toBe(0)
    const { stripe } = makeStripe()
    stripe.createTransfer.mockRejectedValue(stripeRefusal('No such destination'))
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined)

    const result = await runFridaySettlement(stripe, { now: FRIDAY })

    expect(result).toMatchObject({ payoutsPaid: 0, payoutsFailed: 1 })
    const payout = await payoutOf(payoutId)
    expect(payout?.status).toBe('FAILED')
    expect(payout?.failureReason).toBe('No such destination')
    expect(payout?.stripeTransferId).toBeNull()
    expect(payout?.paidAt).toBeNull()
    // The ledger is append-only: the return is a new opposite entry.
    const returns = await returnsOf(payoutId)
    expect(returns).toHaveLength(1)
    expect(returns[0].amountCents).toBe(20000)
    expect(returns[0].sellerUserId).toBe(seller)
    expect((await sellerBalance(seller, FRIDAY)).availableCents).toBe(20000)
    expect(log).toHaveBeenCalled()
    log.mockRestore()
  })

  it('returns the money once, however often the run repeats', async () => {
    const seller = await makeSeller()
    const { payoutId } = await authorisedRequest(seller, 20000)
    const { stripe } = makeStripe()
    stripe.createTransfer.mockRejectedValue(stripeRefusal('No such destination'))
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined)

    await runFridaySettlement(stripe, { now: FRIDAY })
    await runFridaySettlement(stripe, { now: FRIDAY })

    expect(stripe.createTransfer).toHaveBeenCalledTimes(1)
    expect(await returnsOf(payoutId)).toHaveLength(1)
    log.mockRestore()
  })

  it('pays the rest of the queue after a refusal', async () => {
    const [a, b] = [await makeSeller(), await makeSeller()]
    const refused = await authorisedRequest(a, 20000, new Date('2026-10-22T20:00:00Z'))
    const fine = await authorisedRequest(b, 20000, new Date('2026-10-22T21:00:00Z'))
    const { stripe } = makeStripe()
    stripe.createTransfer.mockRejectedValueOnce(stripeRefusal('No such destination'))
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined)

    const result = await runFridaySettlement(stripe, { now: FRIDAY })

    expect(result).toMatchObject({ payoutsPaid: 1, payoutsFailed: 1 })
    expect((await payoutOf(refused.payoutId))?.status).toBe('FAILED')
    expect((await payoutOf(fine.payoutId))?.status).toBe('PAID')
    log.mockRestore()
  })

  // A timeout does not say whether the transfer happened. Returning the money
  // then could pay a seller twice, so the payout stays AUTHORISED and the next
  // run retries under the same idempotency key.
  it('does not treat an outcome it cannot read as a refusal', async () => {
    const seller = await makeSeller()
    const { payoutId } = await authorisedRequest(seller, 20000)
    const { stripe } = makeStripe()
    stripe.createTransfer.mockRejectedValueOnce(Object.assign(new Error('socket hang up'), { type: 'StripeConnectionError' }))
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined)

    const first = await runFridaySettlement(stripe, { now: FRIDAY })

    expect(first).toMatchObject({ payoutsPaid: 0, payoutsFailed: 0, payoutsDeferred: 1 })
    expect((await payoutOf(payoutId))?.status).toBe('AUTHORISED')
    expect(await returnsOf(payoutId)).toHaveLength(0)
    expect(log).toHaveBeenCalledWith(expect.stringContaining(payoutId), expect.objectContaining({ message: 'socket hang up' }))

    const second = await runFridaySettlement(stripe, { now: FRIDAY })
    expect(second.payoutsPaid).toBe(1)
    const keys = stripe.createTransfer.mock.calls.map((c) => c[1])
    expect(keys).toEqual([`shop-withdrawal-${payoutId}`, `shop-withdrawal-${payoutId}`])
    log.mockRestore()
  })
})

describe('a refusal that carries no HTTP status', () => {
  // A request the Stripe client rejects before sending (a validation error) has
  // type StripeInvalidRequestError and no statusCode. It is a refusal: left
  // AUTHORISED it would be deferred, logged and retried every Friday for ever.
  it('is a refusal: marks FAILED and returns the money', async () => {
    const seller = await makeSeller()
    const { payoutId } = await authorisedRequest(seller, 20000)
    const { stripe } = makeStripe()
    stripe.createTransfer.mockRejectedValue(Object.assign(new Error('Invalid destination'), { type: 'StripeInvalidRequestError' }))
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined)

    const result = await runFridaySettlement(stripe, { now: FRIDAY })

    expect(result).toMatchObject({ payoutsPaid: 0, payoutsFailed: 1, payoutsDeferred: 0 })
    const payout = await payoutOf(payoutId)
    expect(payout?.status).toBe('FAILED')
    expect(payout?.failureReason).toBe('Invalid destination')
    expect(await returnsOf(payoutId)).toHaveLength(1)
    expect((await sellerBalance(seller, FRIDAY)).availableCents).toBe(20000)
    log.mockRestore()
  })

  it('is still not a refusal when an HTTP status says the outcome is unknown', async () => {
    const seller = await makeSeller()
    const { payoutId } = await authorisedRequest(seller, 20000)
    const { stripe } = makeStripe()
    stripe.createTransfer.mockRejectedValue(Object.assign(new Error('bad gateway'), { type: 'StripeInvalidRequestError', statusCode: 502 }))
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined)

    const result = await runFridaySettlement(stripe, { now: FRIDAY })

    expect(result).toMatchObject({ payoutsFailed: 0, payoutsDeferred: 1 })
    expect((await payoutOf(payoutId))?.status).toBe('AUTHORISED')
    expect(await returnsOf(payoutId)).toHaveLength(0)
    log.mockRestore()
  })
})

// Stripe forgets an idempotency key after 24 hours and this run is weekly. A
// transfer Stripe made whose answer we never recorded would, a week later, be a
// brand new transfer: the seller paid twice. So Stripe is asked, per payout,
// before anything is sent.
describe('a transfer Stripe already made', () => {
  it('is recorded, never sent again', async () => {
    const seller = await makeSeller()
    const { payoutId } = await authorisedRequest(seller, 20000)
    const { stripe } = makeStripe()
    stripe.listTransfersFor.mockResolvedValue([{ id: `tr_${run}_already` }])
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)

    const result = await runFridaySettlement(stripe, { now: FRIDAY })

    expect(stripe.createTransfer).not.toHaveBeenCalled()
    expect(result).toMatchObject({ payoutsPaid: 1, payoutsFailed: 0, payoutsDeferred: 0 })
    const after = await payoutOf(payoutId)
    expect(after?.status).toBe('PAID')
    expect(after?.stripeTransferId).toBe(`tr_${run}_already`)
    expect(after?.paidAt?.toISOString()).toBe(FRIDAY.toISOString())
    expect(await returnsOf(payoutId)).toHaveLength(0)
    // It is surfaced for the operator, with the transfer's id.
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(`tr_${run}_already`))
    warn.mockRestore()
  })

  it('is looked up by payout id, for the payout destination, from the time of the request', async () => {
    const seller = await makeSeller()
    const { payoutId } = await authorisedRequest(seller, 20000)
    const before = await payoutOf(payoutId)
    const { stripe } = makeStripe()

    await runFridaySettlement(stripe, { now: FRIDAY })

    expect(stripe.listTransfersFor).toHaveBeenCalledTimes(1)
    expect(stripe.listTransfersFor).toHaveBeenCalledWith({
      payoutId,
      destinationAccountId: before?.destinationAccountId,
      createdAfter: before?.queuedAt,
    })
  })

  it('is looked up before the platform balance, because money already sent needs no cover', async () => {
    const seller = await makeSeller()
    const { payoutId } = await authorisedRequest(seller, 20000)
    const { stripe } = makeStripe(0)
    stripe.listTransfersFor.mockResolvedValue([{ id: `tr_${run}_already_poor` }])
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)

    const result = await runFridaySettlement(stripe, { now: FRIDAY })

    expect(result).toMatchObject({ payoutsPaid: 1, payoutsDeferred: 0 })
    expect((await payoutOf(payoutId))?.status).toBe('PAID')
    warn.mockRestore()
  })

  it('survives the real failure: Stripe pays, the answer is lost, and the key has expired by the next run', async () => {
    const seller = await makeSeller()
    const { payoutId } = await authorisedRequest(seller, 20000)
    const { stripe } = makeStripe()
    const made: Array<{ id: string; payoutId: string }> = []
    stripe.createTransfer.mockImplementationOnce(async (params: { metadata: { payoutId: string } }) => {
      transferSeq += 1
      made.push({ id: `tr_${run}_lost_${transferSeq}`, payoutId: params.metadata.payoutId })
      throw Object.assign(new Error('socket hang up'), { type: 'StripeConnectionError' })
    })
    stripe.listTransfersFor.mockImplementation(async (q: { payoutId: string }) =>
      made.filter((t) => t.payoutId === q.payoutId).map((t) => ({ id: t.id }))
    )
    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined)
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)

    const first = await runFridaySettlement(stripe, { now: FRIDAY })
    expect(first).toMatchObject({ payoutsPaid: 0, payoutsDeferred: 1 })
    expect((await payoutOf(payoutId))?.status).toBe('AUTHORISED')
    expect(made).toHaveLength(1)

    // A week later Stripe has forgotten the key, so a second createTransfer
    // would be a second payment. The run must find the first instead.
    const second = await runFridaySettlement(stripe, { now: new Date('2026-10-30T14:00:00Z') })

    expect(second.payoutsPaid).toBe(1)
    expect(made).toHaveLength(1)
    expect(stripe.createTransfer).toHaveBeenCalledTimes(1)
    const after = await payoutOf(payoutId)
    expect(after?.status).toBe('PAID')
    expect(after?.stripeTransferId).toBe(made[0].id)
    error.mockRestore()
    warn.mockRestore()
  })

  it('defers, and sends nothing, when Stripe cannot be asked', async () => {
    const seller = await makeSeller()
    const { payoutId } = await authorisedRequest(seller, 20000)
    const { stripe } = makeStripe()
    stripe.listTransfersFor.mockRejectedValue(new Error('stripe is down'))
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined)

    const result = await runFridaySettlement(stripe, { now: FRIDAY })

    expect(result).toMatchObject({ payoutsPaid: 0, payoutsFailed: 0, payoutsDeferred: 1 })
    expect(stripe.createTransfer).not.toHaveBeenCalled()
    expect((await payoutOf(payoutId))?.status).toBe('AUTHORISED')
    expect(await returnsOf(payoutId)).toHaveLength(0)
    expect(log).toHaveBeenCalledWith(expect.stringContaining(payoutId), expect.objectContaining({ message: 'stripe is down' }))
    log.mockRestore()
  })

  it('records the first and shouts when Stripe has already paid the payout more than once', async () => {
    const seller = await makeSeller()
    const { payoutId } = await authorisedRequest(seller, 20000)
    const { stripe } = makeStripe()
    stripe.listTransfersFor.mockResolvedValue([{ id: `tr_${run}_dup1` }, { id: `tr_${run}_dup2` }])
    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined)
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)

    await runFridaySettlement(stripe, { now: FRIDAY })

    expect(stripe.createTransfer).not.toHaveBeenCalled()
    expect((await payoutOf(payoutId))?.stripeTransferId).toBe(`tr_${run}_dup1`)
    expect(error).toHaveBeenCalledWith(expect.stringContaining(`tr_${run}_dup2`))
    error.mockRestore()
    warn.mockRestore()
  })
})

describe('fridayRunLimit', () => {
  it('defaults to 100 and accepts 1 to 1000', () => {
    expect(fridayRunLimit({} as never)).toBe(100)
    expect(fridayRunLimit({ MONEY_FRIDAY_RUN_LIMIT: '250' } as never)).toBe(250)
    expect(fridayRunLimit({ MONEY_FRIDAY_RUN_LIMIT: '1' } as never)).toBe(1)
    expect(fridayRunLimit({ MONEY_FRIDAY_RUN_LIMIT: '1000' } as never)).toBe(1000)
  })

  it('falls back to the default for anything else', () => {
    for (const bad of ['0', '-5', '1001', '2.5', 'many', '']) {
      expect(fridayRunLimit({ MONEY_FRIDAY_RUN_LIMIT: bad } as never)).toBe(100)
    }
  })
})

/**
 * @jest-environment node
 */

/**
 * Withdrawal as a request (money-safety core, Task 6) against a real database.
 * Pins: a request outside the weekly window is refused and names when it next
 * opens; inside the window it queues a REQUESTED payout and debits the ledger,
 * and creates no Stripe transfer (the Friday run pays); the queue order is
 * total; a double click spends the money once; the negative-balance and floor
 * guards survive; and claimWithdrawal, the one money-critical claim, can be
 * called with both gates off for an admin-initiated payout.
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

// The live Stripe client. Nothing in a request may reach it.
const createTransfer = jest.fn()
jest.mock('@/lib/stripe', () => ({ stripe: { transfers: { create: (...a: unknown[]) => createTransfer(...a) } } }))

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const { requestWithdrawal, claimWithdrawal } = require('@/lib/money/requests') as typeof import('@/lib/money/requests')
const { sellerBalance } = require('@/lib/shop/ledger') as typeof import('@/lib/shop/ledger')
/* eslint-enable @typescript-eslint/no-require-imports */

const INSIDE = new Date('2026-10-22T20:30:00Z') // Thursday 16:30 Eastern, window open
const OUTSIDE = new Date('2026-10-20T20:30:00Z') // Tuesday
/** Every test credit is dated here: a fixed past instant, earlier than OUTSIDE and INSIDE, so no assertion depends on the real clock. */
const CREDITED = new Date('2026-01-01T00:00:00Z')

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0

async function makeUser() {
  n += 1
  return (
    await prisma.user.create({
      data: { email: `req-${n}-${run}@example.test`, firstName: 'U', lastName: `N${n}`, role: 'STAFF' },
      select: { id: true },
    })
  ).id
}
/** A seller with a ready payout account. */
async function makeSeller() {
  const id = await makeUser()
  n += 1
  await prisma.shopPayoutAccount.create({ data: { userId: id, stripeConnectAccountId: `acct_req_${run}_${n}`, payoutsEnabled: true } })
  return id
}
async function creditLedger(userId: string, cents: number) {
  await prisma.shopSellerLedgerEntry.create({
    data: { sellerUserId: userId, kind: 'SALE', amountCents: cents, availableAt: CREDITED },
  })
}

beforeAll(async () => {
  const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (current_database !== TEST_DB) throw new Error(`Refusing to run against ${current_database}`)
})

beforeEach(() => {
  createTransfer.mockReset()
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('requestWithdrawal', () => {
  it('refuses a request outside the window, debits nothing, and says when it next opens', async () => {
    const seller = await makeSeller()
    await creditLedger(seller, 20_000)
    const err = await requestWithdrawal(seller, null, OUTSIDE).catch((e) => e)
    expect(err).toMatchObject({ status: 409 })
    expect(err.message).toMatch(/window/i)
    // The next opening after Tuesday 20 Oct is Thursday 22 Oct.
    expect(err.message).toMatch(/Thursday/)
    expect(err.message).toMatch(/22/)
    expect(await prisma.shopPayout.count({ where: { sellerUserId: seller } })).toBe(0)
    expect((await sellerBalance(seller, INSIDE)).availableCents).toBe(20_000)
  })

  it('queues a request inside the window and debits the ledger', async () => {
    const seller = await makeSeller()
    await creditLedger(seller, 20_000)
    const res = await requestWithdrawal(seller, null, INSIDE)
    expect(res.amountCents).toBe(20_000)
    const payout = await prisma.shopPayout.findUniqueOrThrow({ where: { id: res.payoutId } })
    expect(payout.status).toBe('REQUESTED')
    expect(payout.sellerUserId).toBe(seller)
    expect(payout.amountCents).toBe(20_000)
    expect(payout.queuedAt.getTime()).toBe(INSIDE.getTime())
    expect(res.queuedAt.getTime()).toBe(INSIDE.getTime())
    expect((await sellerBalance(seller, INSIDE)).availableCents).toBe(0)
    const debit = await prisma.shopSellerLedgerEntry.findFirstOrThrow({ where: { payoutId: res.payoutId } })
    expect(debit).toMatchObject({ kind: 'WITHDRAWAL', amountCents: -20_000 })
  })

  it('does not tell a seller inside the window that they must wait', async () => {
    const seller = await makeSeller()
    await creditLedger(seller, 20_000)
    // A refusal for a different reason must not mention the window.
    const err = await requestWithdrawal(seller, 30_000, INSIDE).catch((e) => e)
    expect(err.message).toMatch(/more than your available balance/)
    expect(err.message).not.toMatch(/window/i)
  })

  it('creates no Stripe transfer', async () => {
    const seller = await makeSeller()
    await creditLedger(seller, 20_000)
    await requestWithdrawal(seller, null, INSIDE)
    expect(createTransfer).not.toHaveBeenCalled()
  })

  it('REGRESSION: no payout account, no request -- and nothing is debited', async () => {
    const seller = await makeUser()
    await creditLedger(seller, 20_000)
    await expect(requestWithdrawal(seller, null, INSIDE)).rejects.toMatchObject({ status: 409 })
    expect(await prisma.shopPayout.count({ where: { sellerUserId: seller } })).toBe(0)
    expect((await sellerBalance(seller, INSIDE)).availableCents).toBe(20_000)
  })

  // Review Focus 3: first come, first served must be a total order.
  it('orders two requests in the same millisecond deterministically', async () => {
    const a = await makeSeller()
    const b = await makeSeller()
    await creditLedger(a, 20_000)
    await creditLedger(b, 20_000)
    const [ra, rb] = await Promise.all([requestWithdrawal(a, null, INSIDE), requestWithdrawal(b, null, INSIDE)])
    const queue = await prisma.shopPayout.findMany({
      where: { id: { in: [ra.payoutId, rb.payoutId] } },
      orderBy: [{ queuedAt: 'asc' }, { id: 'asc' }],
    })
    expect(queue).toHaveLength(2)
    expect(queue[0].queuedAt.getTime()).toBe(queue[1].queuedAt.getTime())
    expect(new Set(queue.map((p) => p.id)).size).toBe(2)
    expect(queue.map((p) => p.id)).toEqual([ra.payoutId, rb.payoutId].sort())
  })

  it('serialises a double click so the same money is spent once', async () => {
    const seller = await makeSeller()
    await creditLedger(seller, 20_000)
    const results = await Promise.allSettled([requestWithdrawal(seller, 20_000, INSIDE), requestWithdrawal(seller, 20_000, INSIDE)])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(await prisma.shopPayout.count({ where: { sellerUserId: seller } })).toBe(1)
    expect((await sellerBalance(seller, INSIDE)).availableCents).toBe(0)
  })

  // Review Focus 5, re-pinned: Task 4 asserted this on withdraw(), which this
  // task deletes. The guard has to survive the move, not just exist before it.
  it('refuses a request when the balance is negative', async () => {
    const seller = await makeSeller()
    await creditLedger(seller, -5_000)
    await expect(requestWithdrawal(seller, null, INSIDE)).rejects.toThrow(/nothing available/)
    await expect(requestWithdrawal(seller, 1_000, INSIDE)).rejects.toThrow(/more than your available balance/)
  })

  it('refuses a balance below the floor', async () => {
    const seller = await makeSeller()
    await creditLedger(seller, 9_999)
    await expect(requestWithdrawal(seller, null, INSIDE)).rejects.toThrow(/smallest withdrawal/)
  })
})

describe('claimWithdrawal', () => {
  it('with both gates off, queues outside the window and below the floor', async () => {
    const seller = await makeSeller()
    await creditLedger(seller, 500)
    const res = await claimWithdrawal({
      userId: seller,
      requestedCents: null,
      now: OUTSIDE,
      enforceWindow: false,
      enforceFloor: false,
    })
    expect(res.amountCents).toBe(500)
    expect((await prisma.shopPayout.findUniqueOrThrow({ where: { id: res.payoutId } })).status).toBe('REQUESTED')
    expect((await sellerBalance(seller, OUTSIDE)).availableCents).toBe(0)
  })

  it('records who initiated it and why on the ledger debit', async () => {
    const seller = await makeSeller()
    const admin = await makeUser()
    await creditLedger(seller, 12_000)
    const res = await claimWithdrawal({
      userId: seller,
      requestedCents: 12_000,
      now: OUTSIDE,
      enforceWindow: false,
      enforceFloor: false,
      initiatedByUserId: admin,
      reason: 'Seller asked support to pay out',
    })
    const debit = await prisma.shopSellerLedgerEntry.findFirstOrThrow({ where: { payoutId: res.payoutId } })
    expect(debit).toMatchObject({ kind: 'WITHDRAWAL', amountCents: -12_000, createdByUserId: admin, note: 'Seller asked support to pay out' })
  })

  it('still refuses more than the available balance and a missing payout account with the gates off', async () => {
    const seller = await makeSeller()
    await creditLedger(seller, 500)
    const base = { now: OUTSIDE, enforceWindow: false, enforceFloor: false }
    await expect(claimWithdrawal({ userId: seller, requestedCents: 900, ...base })).rejects.toThrow(/more than your available balance/)
    const bare = await makeUser()
    await creditLedger(bare, 500)
    await expect(claimWithdrawal({ userId: bare, requestedCents: null, ...base })).rejects.toMatchObject({ status: 409 })
  })

  it('with only the window gate off, still enforces the floor', async () => {
    const seller = await makeSeller()
    await creditLedger(seller, 500)
    await expect(
      claimWithdrawal({ userId: seller, requestedCents: null, now: OUTSIDE, enforceWindow: false, enforceFloor: true })
    ).rejects.toThrow(/smallest withdrawal/)
  })
})

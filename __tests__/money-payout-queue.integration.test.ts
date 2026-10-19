/**
 * @jest-environment node
 */

/**
 * The administrator's payout queue against a real database (money-safety core,
 * decision D4 step 3). Pins what the named human deciding a withdrawal is
 * shown: the amount, the seller, the queue position and the result of the
 * automatic Stripe check -- and that a payout which has already been paid,
 * failed or rejected is not in it.
 *
 * Every payout is produced the real way: queued through requestWithdrawal,
 * verified through verifyPayoutRequest against a stub, authorised through
 * authorisePayout. Every credit is dated at the fixed CREDITED instant and
 * every request at the fixed INSIDE instant, so nothing here depends on the
 * real clock. Run `npm run test:db:reset` first.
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
const { listPendingPayouts } = require('@/lib/money/queue') as typeof import('@/lib/money/queue')
/* eslint-enable @typescript-eslint/no-require-imports */
import type { PayoutStripe } from '@/lib/shop/payouts'

const INSIDE = new Date('2026-10-22T20:30:00Z') // Thursday 16:30 Eastern, window open
const LATER = new Date('2026-10-22T21:30:00Z')
const VERIFY_AT = new Date('2026-10-23T09:00:00Z')
const DECIDE_AT = new Date('2026-10-23T10:00:00Z')
/** Every test credit is dated here: a fixed past instant, so no assertion depends on the real clock. */
const CREDITED = new Date('2026-01-01T00:00:00Z')

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0

let sellerUserId: string
let adminUserId: string

async function makeUser(role: 'STAFF' | 'ADMIN') {
  n += 1
  const id = (
    await prisma.user.create({
      data: { email: `queue-${n}-${run}@example.test`, firstName: 'Queued', lastName: `Seller${n}`, role },
      select: { id: true },
    })
  ).id
  await prisma.shopPayoutAccount.create({ data: { userId: id, stripeConnectAccountId: `acct_q_${run}_${n}`, payoutsEnabled: true } })
  return id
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

const okStripe = () => stub({ payoutsEnabled: true, availableCents: 10_000_000 })

async function queueRequest(userId: string, cents: number, at: Date = INSIDE) {
  await prisma.shopSellerLedgerEntry.create({
    data: { sellerUserId: userId, kind: 'SALE', amountCents: cents, availableAt: CREDITED },
  })
  return requestWithdrawal(userId, cents, at)
}

/**
 * The queue is global, and this database is shared with every other suite, so
 * each assertion looks only at the rows this test made.
 */
async function queueFor(ids: string[]) {
  const { payouts } = await listPendingPayouts({ limit: 500, sellerUserIds: [sellerUserId] })
  return payouts.filter((p) => ids.includes(p.payoutId))
}

beforeAll(async () => {
  const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (current_database !== TEST_DB) throw new Error(`Refusing to run against ${current_database}`)
})

beforeEach(async () => {
  sellerUserId = await makeUser('STAFF')
  adminUserId = await makeUser('ADMIN')
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('listPendingPayouts', () => {
  it('shows a checked payout with the figure, the seller and the queue position', async () => {
    const { payoutId } = await queueRequest(sellerUserId, 20_000)
    await verifyPayoutRequest(payoutId, okStripe(), VERIFY_AT)

    const [row] = await queueFor([payoutId])

    expect(row).toMatchObject({
      payoutId,
      status: 'VERIFIED',
      amountCents: 20_000,
      sellerUserId,
      sellerEmail: `queue-${n - 1}-${run}@example.test`,
      queuedAt: INSIDE.toISOString(),
      verifiedAt: VERIFY_AT.toISOString(),
      verificationFailureReason: null,
      authorisedAt: null,
      authorisedByUserId: null,
    })
    expect(row.sellerName).toMatch(/^Queued Seller/)
  })

  /**
   * The reason a REQUESTED payout is in the queue at all: an administrator has
   * to be able to tell "not checked yet" from "checked, and Stripe said no".
   */
  it('shows why the automatic check did not pass, on a payout it left REQUESTED', async () => {
    const { payoutId } = await queueRequest(sellerUserId, 20_000)
    await verifyPayoutRequest(payoutId, stub({ payoutsEnabled: true, availableCents: 100 }), VERIFY_AT)

    const [row] = await queueFor([payoutId])

    expect(row.status).toBe('REQUESTED')
    expect(row.verifiedAt).toBeNull()
    expect(row.verificationFailureReason).toMatch(/balance does not cover/i)
  })

  /**
   * An authorised payout the Friday run keeps refusing (a refund landed and the
   * seller's balance is short) is still an administrator's decision: rejecting
   * it is the only way the money goes back, so it has to be findable.
   */
  it('keeps an authorised payout in the queue, named with who authorised it', async () => {
    const { payoutId } = await queueRequest(sellerUserId, 20_000)
    await verifyPayoutRequest(payoutId, okStripe(), VERIFY_AT)
    await authorisePayout(payoutId, adminUserId, DECIDE_AT)

    const [row] = await queueFor([payoutId])

    expect(row).toMatchObject({
      status: 'AUTHORISED',
      authorisedAt: DECIDE_AT.toISOString(),
      authorisedByUserId: adminUserId,
    })
  })

  it('drops a payout once it has been decided', async () => {
    const rejected = await queueRequest(sellerUserId, 20_000)
    await rejectPayout(rejected.payoutId, adminUserId, 'the seller asked us to cancel it', DECIDE_AT)
    const paid = await queueRequest(sellerUserId, 10_000)
    await prisma.shopPayout.update({ where: { id: paid.payoutId }, data: { status: 'PAID' } })
    const failed = await queueRequest(sellerUserId, 10_000)
    await prisma.shopPayout.update({ where: { id: failed.payoutId }, data: { status: 'FAILED' } })

    expect(await queueFor([rejected.payoutId, paid.payoutId, failed.payoutId])).toEqual([])
  })

  it('reads oldest request first, the order the Friday run pays in', async () => {
    const first = await queueRequest(sellerUserId, 10_000, INSIDE)
    const second = await queueRequest(sellerUserId, 10_000, LATER)

    expect((await queueFor([second.payoutId, first.payoutId])).map((p) => p.payoutId)).toEqual([
      first.payoutId,
      second.payoutId,
    ])
  })

  it('totals what the listed queue comes to, and says when there is more', async () => {
    await queueRequest(sellerUserId, 20_000)
    await queueRequest(sellerUserId, 30_000)
    const one = await listPendingPayouts({ limit: 1, sellerUserIds: [sellerUserId] })
    expect(one.payouts).toHaveLength(1)
    expect(one.totalCents).toBe(one.payouts[0].amountCents)
    expect(one.truncated).toBe(true)
  })

  it('never reveals the destination account', async () => {
    const { payoutId } = await queueRequest(sellerUserId, 20_000)
    const [row] = await queueFor([payoutId])
    const stored = await prisma.shopPayout.findUniqueOrThrow({ where: { id: payoutId }, select: { destinationAccountId: true } })
    expect(JSON.stringify(row)).not.toContain(stored.destinationAccountId)
  })

  it('returns nothing, and reads nothing, for an empty seller list', async () => {
    await queueRequest(sellerUserId, 20_000)
    expect(await listPendingPayouts({ sellerUserIds: [] })).toEqual({ payouts: [], totalCents: 0, truncated: false })
  })

  it('refuses a limit outside 1 to 500', async () => {
    await expect(listPendingPayouts({ limit: 0 })).rejects.toThrow(/1 to 500/)
    await expect(listPendingPayouts({ limit: 501 })).rejects.toThrow(/1 to 500/)
    await expect(listPendingPayouts({ limit: 2.5 })).rejects.toThrow(/1 to 500/)
  })
})

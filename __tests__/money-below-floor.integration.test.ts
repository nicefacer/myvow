/**
 * @jest-environment node
 */

/**
 * Routes out for a balance below the floor (money-safety core, Task 11, spec A6)
 * against a real database. Pins: the $100 floor governs the seller's own
 * control and not whether their money is reachable; an admin can initiate a
 * payout below it; that payout lands REQUESTED and still needs the Stripe check
 * and a named administrator; the reason is validated (10 to 300, never
 * cut short) and recorded on the ledger entry; a dormant balance is given
 * notice before it is queued, only once the notice period has elapsed, only
 * once per period, and any activity resets it. Every payout is produced the
 * real way, through claimWithdrawal. Every credit is dated at a fixed past
 * instant and every assertion runs at a fixed instant, so nothing depends on
 * the real clock. Run `npm run test:db:reset` first.
 */
export {}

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

// The live Stripe client. Nothing here may reach it.
const createTransfer = jest.fn()
jest.mock('@/lib/stripe', () => ({ stripe: { transfers: { create: (...a: unknown[]) => createTransfer(...a) } } }))
// The notice is delivered by email as well as in the app; no mail leaves the test.
const sendNotificationEmail = jest.fn().mockResolvedValue(undefined)
jest.mock('@/lib/email', () => ({ sendNotificationEmail: (...a: unknown[]) => sendNotificationEmail(...a) }))

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const { requestWithdrawal, claimWithdrawal } = require('@/lib/money/requests') as typeof import('@/lib/money/requests')
const { verifyPayoutRequest } = require('@/lib/money/verification') as typeof import('@/lib/money/verification')
const { authorisePayout, REJECTION_REASON_MAX } = require('@/lib/money/authorise') as typeof import('@/lib/money/authorise')
const below = require('@/lib/money/below-floor') as typeof import('@/lib/money/below-floor')
const { adminInitiatedPayout, sweepDormantBalances, dormantDays, dormantNoticeDays } = below
/* eslint-enable @typescript-eslint/no-require-imports */
import type { PayoutStripe } from '@/lib/shop/payouts'

const INSIDE = new Date('2026-10-22T20:30:00Z') // Thursday 16:30 Eastern, window open
/** Every test credit is dated here unless a dormancy test needs an older one: a fixed past instant. */
const CREDITED = new Date('2026-01-01T00:00:00Z')
const LONG_AGO = new Date('2025-01-01T00:00:00Z')
const SWEEP_1 = new Date('2026-10-18T00:00:00Z')
const SWEEP_2 = new Date('2026-11-18T00:00:00Z') // 31 days later: the 30-day notice has elapsed
const SWEEP_MID = new Date('2026-11-01T00:00:00Z') // 14 days later: inside the notice period

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0

let sellerUserId: string
let adminUserId: string
let otherAdminUserId: string

async function makeUser(role: 'STAFF' | 'ADMIN', withAccount: boolean) {
  n += 1
  const id = (
    await prisma.user.create({
      data: { email: `below-${n}-${run}@example.test`, firstName: 'U', lastName: `N${n}`, role },
      select: { id: true },
    })
  ).id
  if (withAccount) {
    await prisma.shopPayoutAccount.create({ data: { userId: id, stripeConnectAccountId: `acct_below_${run}_${n}`, payoutsEnabled: true } })
  }
  return id
}

async function creditLedger(userId: string, cents: number, at: Date = CREDITED) {
  await prisma.shopSellerLedgerEntry.create({
    data: { sellerUserId: userId, kind: 'SALE', amountCents: cents, availableAt: at },
  })
}

const okStripe: PayoutStripe = {
  createExpressAccount: jest.fn(),
  createOnboardingLink: jest.fn(),
  retrieveAccountFlags: jest.fn().mockResolvedValue({ chargesEnabled: true, payoutsEnabled: true }),
  retrieveBalance: jest.fn().mockResolvedValue({ availableCents: 10_000_000 }),
  createTransfer: jest.fn(),
  listTransfersFor: jest.fn(),
}

/** A settings object typed as the environment. */
function env(values: Record<string, string>): NodeJS.ProcessEnv {
  return values as NodeJS.ProcessEnv
}

async function payoutsOf(userId: string) {
  return prisma.shopPayout.findMany({ where: { sellerUserId: userId }, orderBy: { queuedAt: 'asc' } })
}
async function noticesOf(userId: string) {
  return prisma.auditLog.findMany({ where: { action: 'DORMANCY_NOTICE', entityId: userId } })
}
async function inAppNoticesOf(userId: string) {
  return prisma.notification.count({ where: { userId, category: 'earnings', title: { contains: 'inactive' } } })
}
/** Scopes a sweep to one seller: the test database is shared, other suites leave dormant balances in it. */
function sweepOnly(userId: string, now: Date) {
  return sweepDormantBalances({ now, sellerUserIds: [userId] })
}

beforeAll(async () => {
  const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (current_database !== TEST_DB) throw new Error(`Refusing to run against ${current_database}`)
})

beforeEach(async () => {
  createTransfer.mockReset()
  sendNotificationEmail.mockClear()
  sellerUserId = await makeUser('STAFF', true)
  adminUserId = await makeUser('ADMIN', false)
  otherAdminUserId = await makeUser('ADMIN', false)
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('an admin-initiated payout', () => {
  it('lets an admin initiate a payout below the floor', async () => {
    await creditLedger(sellerUserId, 4000)
    const { payoutId } = await adminInitiatedPayout({ sellerUserId, adminUserId, reason: 'account closure', now: INSIDE })
    expect((await prisma.shopPayout.findUnique({ where: { id: payoutId } }))?.amountCents).toBe(4000)
  })

  it('still refuses the seller their own below-floor withdrawal', async () => {
    await creditLedger(sellerUserId, 4000)
    await expect(requestWithdrawal(sellerUserId, null, INSIDE)).rejects.toThrow(/smallest withdrawal/)
  })

  it('an admin-initiated payout still needs verification and authorisation', async () => {
    await creditLedger(sellerUserId, 4000)
    const { payoutId } = await adminInitiatedPayout({ sellerUserId, adminUserId, reason: 'account closure', now: INSIDE })
    expect((await prisma.shopPayout.findUnique({ where: { id: payoutId } }))?.status).toBe('REQUESTED')
    // It cannot be authorised before Stripe has checked it.
    await expect(authorisePayout(payoutId, otherAdminUserId, INSIDE)).rejects.toMatchObject({ status: 409 })
    // It goes through the same two steps as any other: the check, then a named administrator's authorisation.
    await expect(verifyPayoutRequest(payoutId, okStripe, INSIDE)).resolves.toEqual({ ok: true })
    await authorisePayout(payoutId, otherAdminUserId, INSIDE)
    const after = await prisma.shopPayout.findUniqueOrThrow({ where: { id: payoutId } })
    expect(after.status).toBe('AUTHORISED')
    expect(after.authorisedByUserId).toBe(otherAdminUserId)
    expect(createTransfer).not.toHaveBeenCalled()
  })

  it('works outside the weekly window', async () => {
    await creditLedger(sellerUserId, 4000)
    const tuesday = new Date('2026-10-20T20:30:00Z')
    await expect(adminInitiatedPayout({ sellerUserId, adminUserId, reason: 'account closure', now: tuesday })).resolves.toEqual({
      payoutId: expect.any(String),
    })
  })

  it('records the admin and the reason on the ledger debit', async () => {
    await creditLedger(sellerUserId, 4000)
    const { payoutId } = await adminInitiatedPayout({ sellerUserId, adminUserId, reason: 'account closure requested by seller', now: INSIDE })
    const debit = await prisma.shopSellerLedgerEntry.findFirstOrThrow({ where: { payoutId } })
    expect(debit).toMatchObject({
      kind: 'WITHDRAWAL',
      amountCents: -4000,
      createdByUserId: adminUserId,
      note: 'account closure requested by seller',
    })
  })

  it('refuses a reason that is too short, writes nothing, and moves no money', async () => {
    await creditLedger(sellerUserId, 4000)
    await expect(adminInitiatedPayout({ sellerUserId, adminUserId, reason: 'closure', now: INSIDE })).rejects.toMatchObject({ status: 400 })
    // Whitespace does not count towards the ten characters.
    await expect(adminInitiatedPayout({ sellerUserId, adminUserId, reason: `   short   `, now: INSIDE })).rejects.toMatchObject({ status: 400 })
    expect(await payoutsOf(sellerUserId)).toHaveLength(0)
  })

  it('refuses a reason over the limit instead of cutting it short', async () => {
    await creditLedger(sellerUserId, 4000)
    const tooLong = 'x'.repeat(REJECTION_REASON_MAX + 1)
    await expect(adminInitiatedPayout({ sellerUserId, adminUserId, reason: tooLong, now: INSIDE })).rejects.toMatchObject({ status: 400 })
    expect(await payoutsOf(sellerUserId)).toHaveLength(0)
    // Exactly the limit is stored whole.
    const exact = 'y'.repeat(REJECTION_REASON_MAX)
    const { payoutId } = await adminInitiatedPayout({ sellerUserId, adminUserId, reason: exact, now: INSIDE })
    const debit = await prisma.shopSellerLedgerEntry.findFirstOrThrow({ where: { payoutId } })
    expect(debit.note).toBe(exact)
  })

  it('the claim itself refuses an over-long reason, so no other caller can lose it either', async () => {
    await creditLedger(sellerUserId, 4000)
    await expect(
      claimWithdrawal({
        userId: sellerUserId,
        requestedCents: null,
        now: INSIDE,
        enforceWindow: false,
        enforceFloor: false,
        initiatedByUserId: adminUserId,
        reason: 'z'.repeat(REJECTION_REASON_MAX + 1),
      })
    ).rejects.toMatchObject({ status: 400 })
    expect(await payoutsOf(sellerUserId)).toHaveLength(0)
  })

  it('refuses an administrator initiating a payout of their own balance', async () => {
    const adminSeller = await makeUser('ADMIN', true)
    await creditLedger(adminSeller, 4000)
    await expect(adminInitiatedPayout({ sellerUserId: adminSeller, adminUserId: adminSeller, reason: 'account closure', now: INSIDE })).rejects.toMatchObject({
      status: 403,
    })
    expect(await payoutsOf(adminSeller)).toHaveLength(0)
  })

  it('refuses when there is nothing to pay out, and when no payout account is set up', async () => {
    await expect(adminInitiatedPayout({ sellerUserId, adminUserId, reason: 'account closure', now: INSIDE })).rejects.toMatchObject({ status: 409 })
    const bare = await makeUser('STAFF', false)
    await creditLedger(bare, 4000)
    await expect(adminInitiatedPayout({ sellerUserId: bare, adminUserId, reason: 'account closure', now: INSIDE })).rejects.toMatchObject({ status: 409 })
  })
})

describe('the dormancy sweep', () => {
  it('notices a dormant balance before it sweeps it', async () => {
    await creditLedger(sellerUserId, 4000, LONG_AGO)
    const first = await sweepOnly(sellerUserId, SWEEP_1)
    expect(first).toEqual({ noticesSent: 1, swept: 0 })
    // The seller was told, in the app and by email, and nothing was queued.
    expect(await inAppNoticesOf(sellerUserId)).toBe(1)
    expect(await payoutsOf(sellerUserId)).toHaveLength(0)
  })

  it('sweeps only after the notice period has elapsed', async () => {
    await creditLedger(sellerUserId, 4000, LONG_AGO)
    await sweepOnly(sellerUserId, SWEEP_1)
    const second = await sweepOnly(sellerUserId, SWEEP_2)
    expect(second.swept).toBe(1)
  })

  it('queues the sweep as a REQUESTED payout that still needs verification and a named administrator', async () => {
    await creditLedger(sellerUserId, 4000, LONG_AGO)
    await sweepOnly(sellerUserId, SWEEP_1)
    await sweepOnly(sellerUserId, SWEEP_2)
    const [payout] = await payoutsOf(sellerUserId)
    expect(payout).toMatchObject({ status: 'REQUESTED', amountCents: 4000, authorisedByUserId: null })
    const debit = await prisma.shopSellerLedgerEntry.findFirstOrThrow({ where: { payoutId: payout.id } })
    expect(debit.createdByUserId).toBeNull() // the system, not a person
    expect(debit.note).toMatch(/dormancy/i)
    await expect(authorisePayout(payout.id, adminUserId, SWEEP_2)).rejects.toMatchObject({ status: 409 })
    expect(createTransfer).not.toHaveBeenCalled()
  })

  it('does not sweep inside the notice period, and a second run there sends no second notice', async () => {
    await creditLedger(sellerUserId, 4000, LONG_AGO)
    await sweepOnly(sellerUserId, SWEEP_1)
    const mid = await sweepOnly(sellerUserId, SWEEP_MID)
    expect(mid).toEqual({ noticesSent: 0, swept: 0 })
    const again = await sweepOnly(sellerUserId, SWEEP_1)
    expect(again).toEqual({ noticesSent: 0, swept: 0 })
    expect(await noticesOf(sellerUserId)).toHaveLength(1)
    expect(await inAppNoticesOf(sellerUserId)).toBe(1)
    expect(await payoutsOf(sellerUserId)).toHaveLength(0)
  })

  it('does not sweep twice once the period has elapsed', async () => {
    await creditLedger(sellerUserId, 4000, LONG_AGO)
    await sweepOnly(sellerUserId, SWEEP_1)
    await sweepOnly(sellerUserId, SWEEP_2)
    expect(await sweepOnly(sellerUserId, SWEEP_2)).toEqual({ noticesSent: 0, swept: 0 })
    expect(await payoutsOf(sellerUserId)).toHaveLength(1)
  })

  it('leaves a balance that is not dormant alone', async () => {
    await creditLedger(sellerUserId, 4000, new Date('2026-06-01T00:00:00Z')) // 139 days before SWEEP_1
    expect(await sweepOnly(sellerUserId, SWEEP_1)).toEqual({ noticesSent: 0, swept: 0 })
    expect(await noticesOf(sellerUserId)).toHaveLength(0)
  })

  it('treats any later activity as not dormant: a seller who is still earning is never swept', async () => {
    await creditLedger(sellerUserId, 4000, LONG_AGO)
    await creditLedger(sellerUserId, 500, new Date('2026-09-01T00:00:00Z'))
    expect(await sweepOnly(sellerUserId, SWEEP_1)).toEqual({ noticesSent: 0, swept: 0 })
  })

  it('a withdrawal after the notice resets the whole process', async () => {
    await creditLedger(sellerUserId, 40_000, LONG_AGO)
    await sweepOnly(sellerUserId, SWEEP_1) // notice
    // The seller takes part of it before the period ends, and more arrives.
    await requestWithdrawal(sellerUserId, 10_000, INSIDE) // Thursday 2026-10-22, inside the notice period
    await creditLedger(sellerUserId, 4000, new Date('2026-10-23T00:00:00Z'))
    // Past the original notice period, but the seller has been active since: nothing is swept.
    expect(await sweepOnly(sellerUserId, SWEEP_2)).toEqual({ noticesSent: 0, swept: 0 })
    expect(await payoutsOf(sellerUserId)).toHaveLength(1) // only the seller's own request
  })

  it('does not reuse a stale notice: dormant again after activity, the seller is warned afresh', async () => {
    await creditLedger(sellerUserId, 4000, LONG_AGO)
    await sweepOnly(sellerUserId, SWEEP_1) // notice 1
    await creditLedger(sellerUserId, 500, new Date('2026-10-20T00:00:00Z')) // activity after the notice
    const farLater = new Date('2028-01-01T00:00:00Z') // dormant again
    // The old notice pre-dates the activity, so it does not count: a new one first, no sweep.
    expect(await sweepOnly(sellerUserId, farLater)).toEqual({ noticesSent: 1, swept: 0 })
    expect(await noticesOf(sellerUserId)).toHaveLength(2)
    expect(await payoutsOf(sellerUserId)).toHaveLength(0)
  })

  it('skips a dormant balance that has nowhere to go, rather than failing the run', async () => {
    const bare = await makeUser('STAFF', false)
    await creditLedger(bare, 4000, LONG_AGO)
    expect(await sweepOnly(bare, SWEEP_1)).toEqual({ noticesSent: 0, swept: 0 })
    expect(await noticesOf(bare)).toHaveLength(0)
  })

  it('does not record a notice the seller was never sent', async () => {
    // The in-app notice cannot be stored (notification.create rejects and notify swallows it), so the
    // seller was never actually told: no notice may be recorded and nothing may be swept on the strength of it.
    const spy = jest.spyOn(prisma.notification, 'create').mockRejectedValue(new Error('notification table down'))
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      await creditLedger(sellerUserId, 4000, LONG_AGO)
      expect(await sweepOnly(sellerUserId, SWEEP_1)).toEqual({ noticesSent: 0, swept: 0 })
      expect(await noticesOf(sellerUserId)).toHaveLength(0)
      // And so nothing can be swept on the strength of it.
      expect(await sweepOnly(sellerUserId, SWEEP_2)).toEqual({ noticesSent: 0, swept: 0 })
      expect(await payoutsOf(sellerUserId)).toHaveLength(0)
    } finally {
      spy.mockRestore()
      warn.mockRestore()
      error.mockRestore()
    }
  })

  it('honours the limit, most dormant first', async () => {
    const other = await makeUser('STAFF', true)
    await creditLedger(sellerUserId, 4000, LONG_AGO)
    await creditLedger(other, 4000, new Date('2025-02-01T00:00:00Z'))
    const res = await sweepDormantBalances({ now: SWEEP_1, limit: 1, sellerUserIds: [sellerUserId, other] })
    expect(res).toEqual({ noticesSent: 1, swept: 0 })
    expect(await noticesOf(sellerUserId)).toHaveLength(1) // the older credit went first
    expect(await noticesOf(other)).toHaveLength(0)
  })

  it('an empty scope sweeps nobody', async () => {
    await creditLedger(sellerUserId, 4000, LONG_AGO)
    expect(await sweepDormantBalances({ now: SWEEP_1, sellerUserIds: [] })).toEqual({ noticesSent: 0, swept: 0 })
    expect(await noticesOf(sellerUserId)).toHaveLength(0)
  })

  it('runs unscoped without error and still reaches the seller', async () => {
    await creditLedger(sellerUserId, 4000, LONG_AGO)
    const res = await sweepDormantBalances({ now: SWEEP_1, limit: 1000 })
    expect(res.noticesSent).toBeGreaterThanOrEqual(1)
    expect(await noticesOf(sellerUserId)).toHaveLength(1)
  })
})

describe('the dormancy settings', () => {
  it('default to 365 days dormant and a 30 day notice', () => {
    expect(dormantDays(env({}))).toBe(365)
    expect(dormantNoticeDays(env({}))).toBe(30)
  })

  it('accept values in range', () => {
    expect(dormantDays(env({ MONEY_DORMANT_DAYS: '90' }))).toBe(90)
    expect(dormantDays(env({ MONEY_DORMANT_DAYS: '1095' }))).toBe(1095)
    expect(dormantNoticeDays(env({ MONEY_DORMANT_NOTICE_DAYS: '7' }))).toBe(7)
    expect(dormantNoticeDays(env({ MONEY_DORMANT_NOTICE_DAYS: '90' }))).toBe(90)
  })

  it('fall back to the default for anything out of range or not a whole number', () => {
    for (const bad of ['89', '1096', '0', '-5', 'abc', '', '365.5', '1e3']) {
      expect(dormantDays(env({ MONEY_DORMANT_DAYS: bad }))).toBe(365)
    }
    for (const bad of ['6', '91', '0', '-1', 'abc', '', '30.5']) {
      expect(dormantNoticeDays(env({ MONEY_DORMANT_NOTICE_DAYS: bad }))).toBe(30)
    }
  })

  it('drive the sweep: a shorter dormancy makes a more recent balance dormant', async () => {
    await creditLedger(sellerUserId, 4000, new Date('2026-06-01T00:00:00Z'))
    const before = process.env.MONEY_DORMANT_DAYS
    process.env.MONEY_DORMANT_DAYS = '90'
    try {
      expect(await sweepOnly(sellerUserId, SWEEP_1)).toEqual({ noticesSent: 1, swept: 0 })
    } finally {
      if (before === undefined) delete process.env.MONEY_DORMANT_DAYS
      else process.env.MONEY_DORMANT_DAYS = before
    }
  })
})

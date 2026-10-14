/**
 * @jest-environment node
 */

/**
 * The Connect sync write path, against a real database.
 *
 * The regression that matters here is the last test: before this work,
 * Counselor.payoutsEnabled was written nowhere, so createBooking threw for
 * every counselor and the marketplace could not take a booking at all.
 *
 * Set up the database once with:  npm run test:db:reset
 */
const TEST_DB = 'myvow_test'

function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set; cannot derive the test database URL.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}

// Must happen before the modules under test are imported: they read
// DATABASE_URL once, at module scope, and keep it.
process.env.DATABASE_URL = testDatabaseUrl()

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const { syncConnectAccountState } = require('@/lib/escrow/connect-sync')
const ledger = require('@/lib/escrow/ledger')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

const SUBJECT_ID = '00000000-0000-4000-8000-0000000000ff'

async function makeCounselor(accountSuffix: string) {
  return prisma.counselor.create({
    data: {
      providerType: 'PASTORAL_COACH',
      firstName: 'Connect',
      lastName: 'Sync',
      emailAddress: `connect-sync-${accountSuffix}@test.invalid`,
      hourlyRateCents: 10_000,
      isApproved: true,
      approvedAt: new Date(),
      stripeConnectAccountId: `acct_sync_${accountSuffix}`,
      // The default. This is the state every counselor is stuck in today.
      payoutsEnabled: false,
    },
    select: { id: true, stripeConnectAccountId: true },
  })
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  const db = rows[0].current_database
  if (db !== TEST_DB) {
    throw new Error(`Refusing to run: connected to "${db}", expected "${TEST_DB}".`)
  }
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('syncConnectAccountState', () => {
  it('enables payouts and stamps onboarding when both capabilities are live', async () => {
    const c = await makeCounselor(`ok-${Date.now()}`)

    const result = await syncConnectAccountState({
      stripeConnectAccountId: c.stripeConnectAccountId,
      flags: { chargesEnabled: true, payoutsEnabled: true },
    })
    expect(result).toEqual({ matched: true, payoutsEnabled: true })

    const after = await prisma.counselor.findUnique({
      where: { id: c.id },
      select: { payoutsEnabled: true, stripeOnboardedAt: true },
    })
    expect(after.payoutsEnabled).toBe(true)
    expect(after.stripeOnboardedAt).toBeInstanceOf(Date)
  })

  it('turns payouts back off when an account is later restricted', async () => {
    const c = await makeCounselor(`restrict-${Date.now()}`)

    await syncConnectAccountState({
      stripeConnectAccountId: c.stripeConnectAccountId,
      flags: { chargesEnabled: true, payoutsEnabled: true },
    })
    await syncConnectAccountState({
      stripeConnectAccountId: c.stripeConnectAccountId,
      flags: { chargesEnabled: true, payoutsEnabled: false },
    })

    const after = await prisma.counselor.findUnique({
      where: { id: c.id },
      select: { payoutsEnabled: true },
    })
    // A restricted account must not stay trusted just because it once passed.
    expect(after.payoutsEnabled).toBe(false)
  })

  it('stamps stripeOnboardedAt once, not on every later sync', async () => {
    const c = await makeCounselor(`stamp-${Date.now()}`)
    const first = new Date('2026-01-01T00:00:00Z')
    const later = new Date('2026-06-01T00:00:00Z')

    await syncConnectAccountState({
      stripeConnectAccountId: c.stripeConnectAccountId,
      flags: { chargesEnabled: true, payoutsEnabled: true },
      now: first,
    })
    await syncConnectAccountState({
      stripeConnectAccountId: c.stripeConnectAccountId,
      flags: { chargesEnabled: true, payoutsEnabled: true },
      now: later,
    })

    const after = await prisma.counselor.findUnique({
      where: { id: c.id },
      select: { stripeOnboardedAt: true },
    })
    // Records when onboarding completed, not when the last webhook arrived.
    expect(after.stripeOnboardedAt.toISOString()).toBe(first.toISOString())
  })

  it('ignores an account it does not recognise without throwing', async () => {
    const result = await syncConnectAccountState({
      stripeConnectAccountId: 'acct_belongs_to_someone_else',
      flags: { chargesEnabled: true, payoutsEnabled: true },
    })
    expect(result.matched).toBe(false)
  })

  it('a counselor with a MyVow account can be booked before payout onboarding', async () => {
    // Owner decision 2026-10-14: released money lands in the counselor's
    // wallet, so booking needs a MyVow account to credit, not a finished
    // payout (bank) account -- only a withdrawal from the wallet needs that.
    const c = await makeCounselor(`booking-${Date.now()}`)

    await expect(
      ledger.createBooking({
        subjectId: SUBJECT_ID,
        counselorId: c.id,
        serviceId: null,
        grossCents: 10_000,
        discountCents: 0,
        discountCodeId: null,
        currency: 'USD',
        clientEmail: 'client@test.invalid',
        successUrl: 'https://myvow.test/ok',
        cancelUrl: 'https://myvow.test/cancel',
        gateway: {
          async createCheckout() {
            return { checkoutUrl: 'https://checkout.test/s', paymentRef: `pi_${Date.now()}` }
          },
          async transferToCounselor() { return { transferRef: 'tr_1' } },
          async refundToClient() { return { refundRef: 're_1' } },
          async createOnboardingLink() { return { url: 'https://connect.test' } },
          async isPayoutReady() { return true },
          async createSubscriptionCheckout() { return { checkoutUrl: 'https://checkout.test/sub' } },
          async cancelSubscriptionAtPeriodEnd() { return { cancelAt: null } },
        },
      })
    ).rejects.toThrow('Counselor has no MyVow account to receive released money')

    const user = await prisma.user.create({
      data: { email: `connect-sync-user-${Date.now()}@test.invalid`, firstName: 'Connect', lastName: 'Sync', role: 'COACH' },
      select: { id: true },
    })
    await prisma.counselor.update({ where: { id: c.id }, data: { userId: user.id } })
    // payoutsEnabled is still false here, deliberately.

    const { escrowId } = await ledger.createBooking({
      subjectId: SUBJECT_ID,
      counselorId: c.id,
      serviceId: null,
      grossCents: 10_000,
      discountCents: 0,
      discountCodeId: null,
      currency: 'USD',
      clientEmail: 'client@test.invalid',
      successUrl: 'https://myvow.test/ok',
      cancelUrl: 'https://myvow.test/cancel',
      gateway: {
        async createCheckout() {
          return { checkoutUrl: 'https://checkout.test/s', paymentRef: `pi_${Date.now()}_2` }
        },
        async transferToCounselor() { return { transferRef: 'tr_1' } },
        async refundToClient() { return { refundRef: 're_1' } },
        async createOnboardingLink() { return { url: 'https://connect.test' } },
        async isPayoutReady() { return true },
        async createSubscriptionCheckout() { return { checkoutUrl: 'https://checkout.test/sub' } },
        async cancelSubscriptionAtPeriodEnd() { return { cancelAt: null } },
      },
    })
    expect(escrowId).toBeTruthy()
  })
})

// Makes this file a module. Without it TypeScript treats it as a global
// script, and its top-level TEST_DB/prisma collide with the identically named
// declarations in sibling integration suites.
export {}

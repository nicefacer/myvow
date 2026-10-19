/**
 * @jest-environment node
 */

/**
 * Seller withdrawals (Slice 23c) against a real database, Stripe faked.
 * Pins: no payout account, no withdrawal (selling still works); never more
 * than the available balance; two simultaneous withdrawals cannot both spend
 * the same money; a withdrawal is a queued request that pays nothing (the
 * Friday run transfers it); a coach reuses her counselor account; the shared
 * Connect sync keeps shop accounts current. Run `npm run test:db:reset` first.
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
const payouts = require('@/lib/shop/payouts') as typeof import('@/lib/shop/payouts')
const { requestWithdrawal } = require('@/lib/money/requests') as typeof import('@/lib/money/requests')
const { sellerBalance } = require('@/lib/shop/ledger') as typeof import('@/lib/shop/ledger')
const { syncConnectAccountState } = require('@/lib/escrow/connect-sync') as typeof import('@/lib/escrow/connect-sync')
/* eslint-enable @typescript-eslint/no-require-imports */
const { startPayoutOnboarding, payoutDestination } = payouts

/** Thursday 16:30 Eastern: the weekly withdrawal window is open. */
const INSIDE = new Date('2026-10-22T20:30:00Z')
/** Every test credit is dated here: a fixed past instant, earlier than OUTSIDE and INSIDE, so no assertion depends on the real clock. */
const CREDITED = new Date('2026-01-01T00:00:00Z')

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0

async function makeUser(role: 'STAFF' | 'COACH' = 'STAFF') {
  n += 1
  return (
    await prisma.user.create({
      data: { email: `shopw-${n}-${run}@example.test`, firstName: 'U', lastName: `N${n}`, role },
      select: { id: true },
    })
  ).id
}
/** An available SALE credit, as if a paid order's hold had passed. */
async function credit(userId: string, cents: number) {
  await prisma.shopSellerLedgerEntry.create({
    data: { sellerUserId: userId, kind: 'SALE', amountCents: cents, availableAt: CREDITED },
  })
}
async function readyAccount(userId: string) {
  n += 1
  await prisma.shopPayoutAccount.create({ data: { userId, stripeConnectAccountId: `acct_shop_${run}_${n}`, payoutsEnabled: true } })
}
function fakeStripe(over: Partial<Record<string, jest.Mock>> = {}) {
  return {
    createExpressAccount: jest.fn(async (_email: string) => ({ id: `acct_new_${run}_${++n}` })),
    createOnboardingLink: jest.fn(async (_a: string, _r: string, _f: string) => ({ url: 'https://connect.stripe.test/onboard' })),
    retrieveAccountFlags: jest.fn(async (_a: string) => ({ chargesEnabled: true, payoutsEnabled: true })),
    retrieveBalance: jest.fn(async () => ({ availableCents: 0 })),
    createTransfer: jest.fn(async (_p: unknown, _k: string) => ({ id: `tr_${run}_${++n}` })),
    listTransfersFor: jest.fn(async () => []),
    ...over,
  }
}

beforeAll(async () => {
  const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (current_database !== TEST_DB) throw new Error(`Refusing to run against ${current_database}`)
})

afterAll(async () => {
  await prisma.$disconnect()
})

it('REGRESSION: no payout account, no withdrawal -- and nothing is debited', async () => {
  const seller = await makeUser()
  await credit(seller, 5_000)
  await expect(requestWithdrawal(seller, null, INSIDE)).rejects.toMatchObject({ status: 409 })
  expect((await sellerBalance(seller, INSIDE)).availableCents).toBe(5_000)
})

it('queues everything available as a REQUESTED payout, pays nothing, and debits the ledger', async () => {
  const seller = await makeUser()
  await readyAccount(seller)
  await credit(seller, 15_000)
  const res = await requestWithdrawal(seller, null, INSIDE)
  expect(res.amountCents).toBe(15_000)
  expect(await sellerBalance(seller, INSIDE)).toMatchObject({ availableCents: 0, withdrawnCents: 15_000 })
  const payout = await prisma.shopPayout.findUniqueOrThrow({ where: { id: res.payoutId } })
  // Queued, not paid: the transfer belongs to the Friday run.
  expect(payout).toMatchObject({ status: 'REQUESTED', amountCents: 15_000, stripeTransferId: null, paidAt: null })
})

it('REGRESSION: never more than the available balance, and pending sales are not withdrawable', async () => {
  const seller = await makeUser()
  await readyAccount(seller)
  await credit(seller, 10_000)
  await prisma.shopSellerLedgerEntry.create({
    data: { sellerUserId: seller, kind: 'SALE', amountCents: 90_000, availableAt: new Date(INSIDE.getTime() + 86_400_000) },
  })
  await expect(requestWithdrawal(seller, 20_000, INSIDE)).rejects.toMatchObject({ status: 409 })
  expect((await requestWithdrawal(seller, null, INSIDE)).amountCents).toBe(10_000)
})

it('REGRESSION: two simultaneous withdrawals cannot both spend the same money', async () => {
  const seller = await makeUser()
  await readyAccount(seller)
  await credit(seller, 30_000)
  const results = await Promise.allSettled([requestWithdrawal(seller, 30_000, INSIDE), requestWithdrawal(seller, 30_000, INSIDE)])
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
  expect(await prisma.shopPayout.count({ where: { sellerUserId: seller } })).toBe(1)
  expect((await sellerBalance(seller, INSIDE)).availableCents).toBe(0)
})

// The old test here pinned the failed-transfer return. A request makes no
// transfer, so it can neither fail nor return; the return belongs to the
// Friday run. What a request must leave is exactly one debit and no return.
it('a request writes one WITHDRAWAL debit and no WITHDRAWAL_RETURN', async () => {
  const seller = await makeUser()
  await readyAccount(seller)
  await credit(seller, 12_500)
  const res = await requestWithdrawal(seller, null, INSIDE)
  expect((await prisma.shopPayout.findUniqueOrThrow({ where: { id: res.payoutId } })).status).toBe('REQUESTED')
  expect((await sellerBalance(seller, INSIDE)).availableCents).toBe(0)
  const kinds = (await prisma.shopSellerLedgerEntry.findMany({ where: { sellerUserId: seller }, orderBy: { createdAt: 'asc' } })).map((e) => e.kind)
  expect(kinds).toEqual(['SALE', 'WITHDRAWAL'])
})

it('refuses below the minimum', async () => {
  const seller = await makeUser()
  await readyAccount(seller)
  await credit(seller, 50)
  await expect(requestWithdrawal(seller, null, INSIDE)).rejects.toMatchObject({ status: 409 })
})

it('the smallest withdrawal is $100', () => {
  expect(payouts.minWithdrawalCents({} as NodeJS.ProcessEnv)).toBe(10_000)
})

it('refuses a balance below the floor', async () => {
  const seller = await makeUser()
  await readyAccount(seller)
  await credit(seller, 9_999)
  await expect(requestWithdrawal(seller, null, INSIDE)).rejects.toThrow(/smallest withdrawal/)
})

// A refund past zero leaves the seller owing money. Pins an existing guard in
// the withdrawal claim so a rewrite of it cannot silently drop it.
it('refuses a request when the balance is negative', async () => {
  const seller = await makeUser()
  await readyAccount(seller)
  await credit(seller, -5_000)
  await expect(requestWithdrawal(seller, null, INSIDE)).rejects.toThrow(/nothing available/)
  await expect(requestWithdrawal(seller, 1_000, INSIDE)).rejects.toThrow(/more than your available balance/)
})

describe('onboarding', () => {
  it('creates one shop account for a seller and keeps reusing it', async () => {
    const seller = await makeUser()
    const stripe = fakeStripe()
    const args = { userId: seller, email: 'x@example.test', returnUrl: 'https://x/r', refreshUrl: 'https://x/f' }
    await startPayoutOnboarding(args, stripe)
    await startPayoutOnboarding(args, stripe)
    expect(stripe.createExpressAccount).toHaveBeenCalledTimes(1)
    expect(await payoutDestination(seller)).toEqual({ ready: false, via: 'shop' })

    // The shared account.updated sync turns it on.
    const account = await prisma.shopPayoutAccount.findUniqueOrThrow({ where: { userId: seller } })
    const synced = await syncConnectAccountState({ stripeConnectAccountId: account.stripeConnectAccountId, flags: { chargesEnabled: true, payoutsEnabled: true } })
    expect(synced).toEqual({ matched: true, payoutsEnabled: true })
    expect(await payoutDestination(seller)).toMatchObject({ ready: true, via: 'shop' })
  })

  it('a coach with a counselor account reuses it -- nobody onboards twice', async () => {
    const coach = await makeUser('COACH')
    n += 1
    await prisma.counselor.create({
      data: {
        userId: coach,
        providerType: 'PASTORAL_COACH',
        firstName: 'C',
        lastName: 'C',
        emailAddress: `shopw-c-${n}-${run}@test.invalid`,
        hourlyRateCents: 10_000,
        stripeConnectAccountId: `acct_counselor_${run}_${n}`,
        payoutsEnabled: true,
      },
    })
    const stripe = fakeStripe()
    await startPayoutOnboarding({ userId: coach, email: 'c@x.test', returnUrl: 'https://x/r', refreshUrl: 'https://x/f' }, stripe)
    expect(stripe.createExpressAccount).not.toHaveBeenCalled()
    expect(await prisma.shopPayoutAccount.count({ where: { userId: coach } })).toBe(0)
    expect(await payoutDestination(coach)).toMatchObject({ ready: true, via: 'counselor' })
  })
})

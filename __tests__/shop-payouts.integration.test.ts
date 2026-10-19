/**
 * @jest-environment node
 */

/**
 * Seller withdrawals (Slice 23c) against a real database, Stripe faked.
 * Pins: no payout account, no withdrawal (selling still works); never more
 * than the available balance; two simultaneous withdrawals cannot both spend
 * the same money; a failed transfer returns the money as a new entry; a coach
 * reuses her counselor account; the shared Connect sync keeps shop accounts
 * current. Run `npm run test:db:reset` first.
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
const { sellerBalance } = require('@/lib/shop/ledger') as typeof import('@/lib/shop/ledger')
const { syncConnectAccountState } = require('@/lib/escrow/connect-sync') as typeof import('@/lib/escrow/connect-sync')
/* eslint-enable @typescript-eslint/no-require-imports */
const { withdraw, startPayoutOnboarding, payoutDestination } = payouts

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
    data: { sellerUserId: userId, kind: 'SALE', amountCents: cents, availableAt: new Date(Date.now() - 1000) },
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
    createTransfer: jest.fn(async (_p: unknown, _k: string) => ({ id: `tr_${run}_${++n}` })),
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
  await expect(withdraw(seller, null, fakeStripe())).rejects.toMatchObject({ status: 409 })
  expect((await sellerBalance(seller)).availableCents).toBe(5_000)
})

it('withdraws everything available, transfers it idempotently, and debits the ledger', async () => {
  const seller = await makeUser()
  await readyAccount(seller)
  await credit(seller, 15_000)
  const stripe = fakeStripe()
  const res = await withdraw(seller, null, stripe)
  expect(res).toMatchObject({ amountCents: 15_000, status: 'PAID' })
  const [params, key] = stripe.createTransfer.mock.calls[0]
  expect(params).toMatchObject({ amount: 15_000, currency: 'usd' })
  expect(key).toBe(`shop-withdrawal-${res.payoutId}`)
  expect(await sellerBalance(seller)).toMatchObject({ availableCents: 0, withdrawnCents: 15_000 })
  expect((await prisma.shopPayout.findUniqueOrThrow({ where: { id: res.payoutId } })).status).toBe('PAID')
})

it('REGRESSION: never more than the available balance, and pending sales are not withdrawable', async () => {
  const seller = await makeUser()
  await readyAccount(seller)
  await credit(seller, 10_000)
  await prisma.shopSellerLedgerEntry.create({
    data: { sellerUserId: seller, kind: 'SALE', amountCents: 90_000, availableAt: new Date(Date.now() + 86_400_000) },
  })
  await expect(withdraw(seller, 20_000, fakeStripe())).rejects.toMatchObject({ status: 409 })
  expect((await withdraw(seller, null, fakeStripe())).amountCents).toBe(10_000)
})

it('REGRESSION: two simultaneous withdrawals cannot both spend the same money', async () => {
  const seller = await makeUser()
  await readyAccount(seller)
  await credit(seller, 30_000)
  const stripe = fakeStripe()
  const results = await Promise.allSettled([withdraw(seller, 30_000, stripe), withdraw(seller, 30_000, stripe)])
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
  expect(stripe.createTransfer).toHaveBeenCalledTimes(1)
  expect((await sellerBalance(seller)).availableCents).toBe(0)
})

it('a failed transfer returns the money as a new entry, and the payout is FAILED', async () => {
  const seller = await makeUser()
  await readyAccount(seller)
  await credit(seller, 12_500)
  const res = await withdraw(seller, null, fakeStripe({ createTransfer: jest.fn(async () => { throw new Error('insufficient platform balance') }) }))
  expect(res.status).toBe('FAILED')
  expect((await sellerBalance(seller)).availableCents).toBe(12_500)
  const kinds = (await prisma.shopSellerLedgerEntry.findMany({ where: { sellerUserId: seller }, orderBy: { createdAt: 'asc' } })).map((e) => e.kind)
  expect(kinds).toEqual(['SALE', 'WITHDRAWAL', 'WITHDRAWAL_RETURN'])
})

it('refuses below the minimum', async () => {
  const seller = await makeUser()
  await readyAccount(seller)
  await credit(seller, 50)
  await expect(withdraw(seller, null, fakeStripe())).rejects.toMatchObject({ status: 409 })
})

it('the smallest withdrawal is $100', () => {
  expect(payouts.minWithdrawalCents({} as NodeJS.ProcessEnv)).toBe(10_000)
})

it('refuses a balance below the floor', async () => {
  const seller = await makeUser()
  await readyAccount(seller)
  await credit(seller, 9_999)
  await expect(withdraw(seller, null, fakeStripe())).rejects.toThrow(/smallest withdrawal/)
})

// A refund past zero leaves the seller owing money. Pins an existing guard in
// withdraw() so a rewrite of that function cannot silently drop it.
it('refuses a request when the balance is negative', async () => {
  const seller = await makeUser()
  await readyAccount(seller)
  await credit(seller, -5_000)
  await expect(withdraw(seller, null, fakeStripe())).rejects.toThrow(/nothing available/)
  await expect(withdraw(seller, 1_000, fakeStripe())).rejects.toThrow(/more than your available balance/)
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

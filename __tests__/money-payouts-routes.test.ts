/**
 * @jest-environment node
 */

/**
 * GET /api/wallet and GET /api/shop/seller (money-safety core, Task 13): both
 * tell the client whether the withdrawal window is open, and they say it
 * IDENTICALLY, because the Earnings page reads either. Only Date is faked, at a
 * fixed instant, so nothing here depends on the real clock.
 */
export {}

const mockSession = jest.fn()
jest.mock('next-auth', () => ({ getServerSession: (...a: unknown[]) => mockSession(...a) }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))
jest.mock('@/lib/prisma', () => ({ prisma: {} }))
jest.mock('@/lib/coach-storefront/http', () => ({
  ...jest.requireActual('@/lib/coach-storefront/http'),
  requireActor: async () => ({ userId: 'u1', role: 'COACH' }),
}))
jest.mock('@/lib/wallet/wallet', () => ({ walletBalance: async () => ({ availableCents: 20_000 }), walletHistory: async () => [] }))
jest.mock('@/lib/wallet/activity', () => ({ moneyActivity: async () => [], activityMetrics: () => ({}) }))
jest.mock('@/lib/shop/products', () => ({ canSellInShop: () => true }))
jest.mock('@/lib/shop/ledger', () => ({
  listSellerProducts: async () => [],
  listSellerSales: async () => [],
  sellerBalance: async () => ({ availableCents: 20_000 }),
}))
jest.mock('@/lib/shop/payouts', () => ({
  ...jest.requireActual('@/lib/shop/payouts'),
  payoutDestination: async () => ({ ready: true, accountId: 'acct_secret_1', via: 'shop' }),
  listPayouts: async () => [],
}))

/* eslint-disable @typescript-eslint/no-require-imports */
const walletRoute = require('@/app/api/wallet/route') as typeof import('@/app/api/wallet/route')
const sellerRoute = require('@/app/api/shop/seller/route') as typeof import('@/app/api/shop/seller/route')
/* eslint-enable @typescript-eslint/no-require-imports */

// Thursday 16:30 Eastern, inside the window; and a Tuesday, outside it.
const INSIDE = new Date('2026-10-22T20:30:00Z')
const OUTSIDE = new Date('2026-10-20T20:30:00Z')

/** Fake Date and nothing else, so promises and timers behave normally. */
function at(instant: Date) {
  jest.useFakeTimers({
    now: instant,
    doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'clearImmediate', 'queueMicrotask', 'hrtime', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback'],
  })
}

async function payoutsOf(route: { GET: () => Promise<Response> }) {
  const res = await route.GET()
  expect(res.status).toBe(200)
  return (await res.json()).payouts
}

afterEach(() => {
  jest.useRealTimers()
})

describe.each([
  ['/api/wallet', () => walletRoute],
  ['/api/shop/seller', () => sellerRoute],
])('GET %s', (_name, route) => {
  it('inside the window: open, and no next opening', async () => {
    at(INSIDE)
    expect(await payoutsOf(route())).toEqual({
      ready: true,
      via: 'shop',
      minWithdrawalCents: 10_000,
      windowOpen: true,
      nextWindowOpensAt: null,
      history: [],
    })
  })

  it('outside the window: shut, and the next opening as an ISO string', async () => {
    at(OUTSIDE)
    expect(await payoutsOf(route())).toEqual({
      ready: true,
      via: 'shop',
      minWithdrawalCents: 10_000,
      windowOpen: false,
      nextWindowOpensAt: '2026-10-22T20:00:00.000Z',
      history: [],
    })
  })

  it('never returns the payout account id', async () => {
    at(INSIDE)
    expect(JSON.stringify(await payoutsOf(route()))).not.toContain('acct_')
  })
})

it('the two routes build the same payouts object at the same instant', async () => {
  for (const instant of [INSIDE, OUTSIDE]) {
    at(instant)
    expect(await payoutsOf(walletRoute)).toEqual(await payoutsOf(sellerRoute))
    jest.useRealTimers()
  }
})

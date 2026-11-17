/**
 * @jest-environment node
 */

/**
 * The Friday settlement cron route (money-safety core, Task 9): guarded by
 * CRON_SECRET in constant time, POST only, and it returns counts and nothing
 * else. The run itself is covered against a real database in
 * money-friday-run.integration.test.ts; here it is stubbed so the route's own
 * contract is what is under test.
 */
// Makes this file a module. Without a top-level import or export a test file
// is a script, and its top-level declarations share one global scope with
// every other script-shaped test file, so two of them declaring the same
// name is a tsc error in a file neither author touched.
export {}

const mockRun = jest.fn()
jest.mock('@/lib/money/friday-run', () => ({ runFridaySettlement: (...a: unknown[]) => mockRun(...a) }))
const mockStripe = { retrieveBalance: jest.fn(), createTransfer: jest.fn() }
jest.mock('@/lib/shop/payouts', () => ({ livePayoutStripe: async () => mockStripe }))

/* eslint-disable @typescript-eslint/no-require-imports */
const route = require('@/app/api/cron/friday-settlement/route') as typeof import('@/app/api/cron/friday-settlement/route')
/* eslint-enable @typescript-eslint/no-require-imports */

const COUNTS = { refundsSettled: 0, payoutsPaid: 2, payoutsFailed: 1, payoutsStale: 0, payoutsDeferred: 3 }

function call(authorization?: string) {
  return route.POST(new Request('http://localhost/api/cron/friday-settlement', { method: 'POST', headers: authorization ? { authorization } : {} }))
}

const originalSecret = process.env.CRON_SECRET
afterEach(() => {
  mockRun.mockReset()
  if (originalSecret === undefined) delete process.env.CRON_SECRET
  else process.env.CRON_SECRET = originalSecret
})

describe('POST /api/cron/friday-settlement', () => {
  it('refuses a call with no secret configured, however it is authorised', async () => {
    delete process.env.CRON_SECRET
    expect((await call('Bearer ')).status).toBe(401)
    expect((await call()).status).toBe(401)
    expect(mockRun).not.toHaveBeenCalled()
  })

  it('refuses a missing or wrong secret and runs nothing', async () => {
    process.env.CRON_SECRET = 'right-secret'
    expect((await call()).status).toBe(401)
    expect((await call('Bearer wrong-secret')).status).toBe(401)
    expect((await call('right-secret')).status).toBe(401)
    expect(mockRun).not.toHaveBeenCalled()
  })

  it('runs with the live Stripe client and returns the counts only', async () => {
    process.env.CRON_SECRET = 'right-secret'
    mockRun.mockResolvedValue(COUNTS)
    const res = await call('Bearer right-secret')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(COUNTS)
    expect(mockRun).toHaveBeenCalledTimes(1)
    expect(mockRun.mock.calls[0][0]).toBe(mockStripe)
  })

  it('is POST only and allows five minutes', () => {
    expect(Object.keys(route).filter((k) => /^(GET|PUT|PATCH|DELETE)$/.test(k))).toEqual([])
    expect(route.maxDuration).toBe(300)
  })

  it('answers a failed run with a generic error, not the cause', async () => {
    process.env.CRON_SECRET = 'right-secret'
    mockRun.mockRejectedValue(new Error('connection string postgres://secret'))
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined)
    const res = await call('Bearer right-secret')
    expect(res.status).toBe(500)
    expect(JSON.stringify(await res.json())).not.toContain('postgres://')
    log.mockRestore()
  })
})

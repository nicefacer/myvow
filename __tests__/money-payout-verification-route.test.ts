/**
 * @jest-environment node
 */

/**
 * The payout-verification cron route: guarded by CRON_SECRET in constant time,
 * POST only, and it returns counts and nothing else. The sweep itself is
 * covered against a real database in money-verification.integration.test.ts;
 * here it is stubbed so the route's own contract is what is under test.
 */
export {}

const mockSweep = jest.fn()
jest.mock('@/lib/money/verification', () => ({ retryQueuedVerifications: (...a: unknown[]) => mockSweep(...a) }))
const mockStripe = { retrieveAccountFlags: jest.fn(), retrieveBalance: jest.fn() }
jest.mock('@/lib/shop/payouts', () => ({ livePayoutStripe: async () => mockStripe }))

/* eslint-disable @typescript-eslint/no-require-imports */
const route = require('@/app/api/cron/payout-verification/route') as typeof import('@/app/api/cron/payout-verification/route')
/* eslint-enable @typescript-eslint/no-require-imports */

const COUNTS = { examined: 3, verified: 2, stillUnverified: 1 }

function call(authorization?: string) {
  return route.POST(
    new Request('http://localhost/api/cron/payout-verification', {
      method: 'POST',
      headers: authorization ? { authorization } : {},
    })
  )
}

const originalSecret = process.env.CRON_SECRET
afterEach(() => {
  mockSweep.mockReset()
  if (originalSecret === undefined) delete process.env.CRON_SECRET
  else process.env.CRON_SECRET = originalSecret
})

describe('POST /api/cron/payout-verification', () => {
  it('refuses a call with no secret configured, however it is authorised', async () => {
    delete process.env.CRON_SECRET
    expect((await call('Bearer ')).status).toBe(401)
    expect((await call()).status).toBe(401)
    expect(mockSweep).not.toHaveBeenCalled()
  })

  it('refuses a missing or wrong secret and sweeps nothing', async () => {
    process.env.CRON_SECRET = 'right-secret'
    expect((await call()).status).toBe(401)
    expect((await call('Bearer wrong-secret')).status).toBe(401)
    expect((await call('right-secret')).status).toBe(401)
    expect(mockSweep).not.toHaveBeenCalled()
  })

  it('sweeps with the live Stripe client and returns the counts only', async () => {
    process.env.CRON_SECRET = 'right-secret'
    mockSweep.mockResolvedValue(COUNTS)
    const res = await call('Bearer right-secret')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(COUNTS)
    expect(mockSweep).toHaveBeenCalledTimes(1)
    expect(mockSweep.mock.calls[0][0]).toBe(mockStripe)
  })

  it('is POST only and allows five minutes', () => {
    expect(Object.keys(route).filter((k) => /^(GET|PUT|PATCH|DELETE)$/.test(k))).toEqual([])
    expect(route.maxDuration).toBe(300)
  })

  it('answers a failed sweep with a generic error, not the cause', async () => {
    process.env.CRON_SECRET = 'right-secret'
    mockSweep.mockRejectedValue(new Error('connection string postgres://secret'))
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined)
    const res = await call('Bearer right-secret')
    expect(res.status).toBe(500)
    expect(JSON.stringify(await res.json())).not.toContain('postgres://')
    log.mockRestore()
  })
})

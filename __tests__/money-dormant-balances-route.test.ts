/**
 * @jest-environment node
 */
export {}

/**
 * The dormancy sweep cron route (money-safety core, Task 11): guarded by
 * CRON_SECRET in constant time, POST only, it sweeps every seller (it never
 * scopes the run), and it returns counts and nothing else. The sweep itself is
 * covered against a real database in money-below-floor.integration.test.ts;
 * here it is stubbed so the route's own contract is what is under test.
 */
const mockSweep = jest.fn()
jest.mock('@/lib/money/below-floor', () => ({ sweepDormantBalances: (...a: unknown[]) => mockSweep(...a) }))

/* eslint-disable @typescript-eslint/no-require-imports */
const dormantRoute = require('@/app/api/cron/dormant-balances/route') as typeof import('@/app/api/cron/dormant-balances/route')
/* eslint-enable @typescript-eslint/no-require-imports */

const COUNTS = { noticesSent: 2, swept: 1 }

function callDormant(authorization?: string) {
  return dormantRoute.POST(new Request('http://localhost/api/cron/dormant-balances', { method: 'POST', headers: authorization ? { authorization } : {} }))
}

const originalSecret = process.env.CRON_SECRET
afterEach(() => {
  mockSweep.mockReset()
  if (originalSecret === undefined) delete process.env.CRON_SECRET
  else process.env.CRON_SECRET = originalSecret
})

describe('POST /api/cron/dormant-balances', () => {
  it('refuses a call with no secret configured, however it is authorised', async () => {
    delete process.env.CRON_SECRET
    expect((await callDormant('Bearer ')).status).toBe(401)
    expect((await callDormant()).status).toBe(401)
    expect(mockSweep).not.toHaveBeenCalled()
  })

  it('refuses a missing or wrong secret and sweeps nothing', async () => {
    process.env.CRON_SECRET = 'right-secret'
    expect((await callDormant()).status).toBe(401)
    expect((await callDormant('Bearer wrong-secret')).status).toBe(401)
    expect((await callDormant('right-secret')).status).toBe(401)
    expect(mockSweep).not.toHaveBeenCalled()
  })

  it('sweeps every seller, with no scope, and returns the counts only', async () => {
    process.env.CRON_SECRET = 'right-secret'
    mockSweep.mockResolvedValue(COUNTS)
    const res = await callDormant('Bearer right-secret')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(COUNTS)
    expect(mockSweep).toHaveBeenCalledTimes(1)
    // No arguments at all: in particular no sellerUserIds, which would narrow the run.
    expect(mockSweep.mock.calls[0]).toEqual([])
  })

  it('is POST only and allows five minutes', () => {
    expect(Object.keys(dormantRoute).filter((k) => /^(GET|PUT|PATCH|DELETE)$/.test(k))).toEqual([])
    expect(dormantRoute.maxDuration).toBe(300)
  })

  it('answers a failed sweep with a generic error, not the cause', async () => {
    process.env.CRON_SECRET = 'right-secret'
    mockSweep.mockRejectedValue(new Error('connection string postgres://secret'))
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined)
    const res = await callDormant('Bearer right-secret')
    expect(res.status).toBe(500)
    expect(JSON.stringify(await res.json())).not.toContain('postgres://')
    log.mockRestore()
  })
})

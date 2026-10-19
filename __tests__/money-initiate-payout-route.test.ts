/**
 * @jest-environment node
 */

/**
 * POST /api/admin/money/payouts/initiate (money-safety core, Task 11): the
 * same admin guard as the authorise and reject routes, a reason of 10 to 300
 * characters, and the acting administrator taken from the session and never the
 * body. The library is covered against a real database in
 * money-below-floor.integration.test.ts; here it is stubbed so the route's own
 * contract is what is under test.
 */
export {}

const mockSession = jest.fn()
jest.mock('next-auth', () => ({ getServerSession: (...a: unknown[]) => mockSession(...a) }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))
const mockFindUser = jest.fn()
jest.mock('@/lib/prisma', () => ({ prisma: { user: { findUnique: (...a: unknown[]) => mockFindUser(...a) } } }))
const mockInitiate = jest.fn()
jest.mock('@/lib/money/below-floor', () => ({
  INITIATION_REASON_MIN: 10,
  adminInitiatedPayout: (...a: unknown[]) => mockInitiate(...a),
}))
const mockCheck = jest.fn()
jest.mock('@/lib/money/verification', () => ({ checkQueuedPayout: (...a: unknown[]) => mockCheck(...a) }))

/* eslint-disable @typescript-eslint/no-require-imports */
const route = require('@/app/api/admin/money/payouts/initiate/route') as typeof import('@/app/api/admin/money/payouts/initiate/route')
const { CourseBuilderError } = require('@/lib/course-builder/errors') as typeof import('@/lib/course-builder/errors')
/* eslint-enable @typescript-eslint/no-require-imports */

function call(body: unknown) {
  return route.POST(new Request('http://localhost/api/admin/money/payouts/initiate', { method: 'POST', body: JSON.stringify(body) }))
}

const GOOD = { sellerUserId: 'seller-1', reason: 'account closure requested' }

beforeEach(() => {
  mockSession.mockReset().mockResolvedValue({ user: { email: 'admin@example.test' } })
  mockFindUser.mockReset().mockResolvedValue({ id: 'admin-1', role: 'ADMIN' })
  mockInitiate.mockReset().mockResolvedValue({ payoutId: 'payout-1' })
  mockCheck.mockReset().mockResolvedValue({ ok: true })
})

describe('POST /api/admin/money/payouts/initiate', () => {
  it('refuses a caller with no session', async () => {
    mockSession.mockResolvedValue(null)
    expect((await call(GOOD)).status).toBe(401)
    expect(mockInitiate).not.toHaveBeenCalled()
  })

  it('refuses anyone who is not an administrator', async () => {
    for (const role of ['MEMBER', 'COACH', 'STAFF']) {
      mockFindUser.mockResolvedValue({ id: 'u', role })
      expect((await call(GOOD)).status).toBe(403)
    }
    expect(mockInitiate).not.toHaveBeenCalled()
  })

  it('refuses a reason outside 10 to 300 characters rather than cutting it short', async () => {
    expect((await call({ ...GOOD, reason: 'closure' })).status).toBe(400)
    expect((await call({ ...GOOD, reason: 'x'.repeat(301) })).status).toBe(400)
    expect((await call({ sellerUserId: 'seller-1' })).status).toBe(400)
    expect(mockInitiate).not.toHaveBeenCalled()
    expect((await call({ ...GOOD, reason: 'x'.repeat(300) })).status).toBe(200)
  })

  it('takes the acting administrator from the session, whatever the body claims', async () => {
    const res = await call({ ...GOOD, adminUserId: 'someone-else' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, payoutId: 'payout-1' })
    expect(mockInitiate).toHaveBeenCalledWith({ sellerUserId: 'seller-1', adminUserId: 'admin-1', reason: GOOD.reason })
  })

  /**
   * D4 step 2: the administrator who authorises this payout must be approving a
   * figure the system has already checked, so the check runs on the way in,
   * after the claim and before anybody sees the queue.
   */
  it('runs the automatic Stripe check on the payout it just queued', async () => {
    const order: string[] = []
    mockInitiate.mockImplementation(async () => {
      order.push('claim')
      return { payoutId: 'payout-1' }
    })
    mockCheck.mockImplementation(async () => {
      order.push('check')
      return { ok: true }
    })
    expect((await call(GOOD)).status).toBe(200)
    expect(order).toEqual(['claim', 'check'])
    expect(mockCheck).toHaveBeenCalledWith('payout-1')
  })

  it('still reports the queued payout when the check refuses, because the money is already claimed', async () => {
    mockCheck.mockResolvedValue({ ok: false, reason: 'Stripe could not be reached to verify this payout.' })
    const res = await call(GOOD)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, payoutId: 'payout-1' })
  })

  it('runs no check when the claim itself was refused', async () => {
    mockInitiate.mockRejectedValue(new CourseBuilderError(409, 'There is nothing available to withdraw yet.'))
    expect((await call(GOOD)).status).toBe(409)
    expect(mockCheck).not.toHaveBeenCalled()
  })

  it('passes a library refusal through with its status', async () => {
    mockInitiate.mockRejectedValue(new CourseBuilderError(409, 'There is nothing available to withdraw yet.'))
    const res = await call(GOOD)
    expect(res.status).toBe(409)
    expect((await res.json()).error).toMatch(/nothing available/)
  })

  it('answers an unexpected failure with a generic error, and logs its cause', async () => {
    mockInitiate.mockRejectedValue(new Error('connection string postgres://secret'))
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined)
    const res = await call(GOOD)
    expect(res.status).toBe(500)
    expect(JSON.stringify(await res.json())).not.toContain('postgres://')
    expect(log).toHaveBeenCalled()
    log.mockRestore()
  })
})

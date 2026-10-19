/**
 * @jest-environment node
 */

/**
 * GET /api/admin/money/payouts: the same admin guard as the authorise, reject
 * and initiate routes, and nothing in the answer that an administrator should
 * not see. The library is covered against a real database in
 * money-payout-queue.integration.test.ts; here it is stubbed so the route's own
 * contract is what is under test.
 */
export {}

const mockSession = jest.fn()
jest.mock('next-auth', () => ({ getServerSession: (...a: unknown[]) => mockSession(...a) }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))
const mockFindUser = jest.fn()
jest.mock('@/lib/prisma', () => ({ prisma: { user: { findUnique: (...a: unknown[]) => mockFindUser(...a) } } }))
const mockList = jest.fn()
jest.mock('@/lib/money/queue', () => ({ listPendingPayouts: (...a: unknown[]) => mockList(...a) }))

/* eslint-disable @typescript-eslint/no-require-imports */
const route = require('@/app/api/admin/money/payouts/route') as typeof import('@/app/api/admin/money/payouts/route')
/* eslint-enable @typescript-eslint/no-require-imports */

const QUEUE = {
  payouts: [
    {
      payoutId: 'payout-1',
      status: 'VERIFIED',
      amountCents: 20_000,
      sellerUserId: 'seller-1',
      sellerName: 'A Seller',
      sellerEmail: 'seller@example.test',
      queuedAt: '2026-10-22T20:30:00.000Z',
      verifiedAt: '2026-10-22T20:30:01.000Z',
      verificationFailureReason: null,
      authorisedAt: null,
      authorisedByUserId: null,
    },
  ],
  totalCents: 20_000,
  truncated: false,
}

function call(url = 'http://localhost/api/admin/money/payouts') {
  return route.GET(new Request(url))
}

beforeEach(() => {
  mockSession.mockReset().mockResolvedValue({ user: { email: 'admin@example.test' } })
  mockFindUser.mockReset().mockResolvedValue({ id: 'admin-1', role: 'ADMIN' })
  mockList.mockReset().mockResolvedValue(QUEUE)
})

describe('GET /api/admin/money/payouts', () => {
  it('refuses a caller with no session', async () => {
    mockSession.mockResolvedValue(null)
    expect((await call()).status).toBe(401)
    expect(mockList).not.toHaveBeenCalled()
  })

  it('refuses anyone who is not an administrator', async () => {
    for (const role of ['MEMBER', 'COACH', 'STAFF']) {
      mockFindUser.mockResolvedValue({ id: 'u', role })
      expect((await call()).status).toBe(403)
    }
    expect(mockList).not.toHaveBeenCalled()
  })

  it('refuses a caller whose session names no user row', async () => {
    mockFindUser.mockResolvedValue(null)
    expect((await call()).status).toBe(403)
    expect(mockList).not.toHaveBeenCalled()
  })

  it('answers the queue to an admin and a super admin', async () => {
    for (const role of ['ADMIN', 'SUPER_ADMIN']) {
      mockFindUser.mockResolvedValue({ id: 'admin-1', role })
      const res = await call()
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual(QUEUE)
    }
  })

  it('takes a limit from the query string and ignores anything that is not a whole number', async () => {
    await call('http://localhost/api/admin/money/payouts?limit=25')
    expect(mockList).toHaveBeenLastCalledWith({ limit: 25 })
    for (const bad of ['', 'all', '2.5', '-1', '1e3']) {
      await call(`http://localhost/api/admin/money/payouts?limit=${bad}`)
      expect(mockList).toHaveBeenLastCalledWith({})
    }
  })

  it('answers a limit out of range with 400, not 500', async () => {
    mockList.mockRejectedValue(new RangeError('The payout queue limit must be a whole number from 1 to 500.'))
    const res = await call('http://localhost/api/admin/money/payouts?limit=9999')
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/1 to 500/)
  })

  it('answers an unexpected failure with a generic error, and logs its cause', async () => {
    mockList.mockRejectedValue(new Error('connection string postgres://secret'))
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined)
    const res = await call()
    expect(res.status).toBe(500)
    expect(JSON.stringify(await res.json())).not.toContain('postgres://')
    expect(log).toHaveBeenCalled()
    log.mockRestore()
  })

  it('is a read: it exposes no other method', () => {
    expect(Object.keys(route).filter((k) => /^(POST|PUT|PATCH|DELETE)$/.test(k))).toEqual([])
  })
})

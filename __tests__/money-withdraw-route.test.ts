/**
 * @jest-environment node
 */

/**
 * POST /api/shop/withdraw: the seller's request path, and the one place the
 * automatic Stripe check of decision D4 step 2 is triggered for a seller's own
 * withdrawal.
 *
 * The check runs AFTER the claim has committed and BEFORE any human sees the
 * payout, and it is best-effort: by the time it runs the ledger is already
 * debited and the payout exists REQUESTED, so a Stripe outage must leave the
 * seller a queued request (with the reason recorded on it, for the retry sweep
 * and the admin queue) rather than an error answer saying nothing happened.
 *
 * The library halves are covered against a real database in
 * money-requests.integration.test.ts and money-verification.integration.test.ts;
 * here both are stubbed so the route's own contract is what is under test.
 */
export {}

const mockRequest = jest.fn()
jest.mock('@/lib/money/requests', () => ({ requestWithdrawal: (...a: unknown[]) => mockRequest(...a) }))
const mockCheck = jest.fn()
jest.mock('@/lib/money/verification', () => ({ checkQueuedPayout: (...a: unknown[]) => mockCheck(...a) }))
jest.mock('@/lib/coach-storefront/http', () => ({
  ...jest.requireActual('@/lib/coach-storefront/http'),
  requireActor: async () => ({ userId: 'seller-1', role: 'COACH' }),
  limitWrites: () => undefined,
}))
jest.mock('@/lib/shop/products', () => ({ canSellInShop: () => true }))

/* eslint-disable @typescript-eslint/no-require-imports */
const route = require('@/app/api/shop/withdraw/route') as typeof import('@/app/api/shop/withdraw/route')
const { HttpError } = require('@/lib/coach-storefront/http') as typeof import('@/lib/coach-storefront/http')
/* eslint-enable @typescript-eslint/no-require-imports */

const QUEUED_AT = new Date('2026-10-22T20:30:00Z') // Thursday 16:30 Eastern, window open
const QUEUED = { payoutId: 'payout-1', amountCents: 20_000, queuedAt: QUEUED_AT }

function call(body: unknown = {}) {
  return route.POST(new Request('http://localhost/api/shop/withdraw', { method: 'POST', body: JSON.stringify(body) }))
}

beforeEach(() => {
  mockRequest.mockReset().mockResolvedValue(QUEUED)
  mockCheck.mockReset().mockResolvedValue({ ok: true })
})

describe('POST /api/shop/withdraw', () => {
  it('queues the request and then runs the automatic Stripe check on it', async () => {
    const res = await call({ amountCents: 20_000 })

    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ ...QUEUED, queuedAt: QUEUED_AT.toISOString() })
    expect(mockRequest).toHaveBeenCalledWith('seller-1', 20_000)
    expect(mockCheck).toHaveBeenCalledWith(QUEUED.payoutId)
  })

  it('checks the payout after the claim, never before it', async () => {
    const order: string[] = []
    mockRequest.mockImplementation(async () => {
      order.push('claim')
      return QUEUED
    })
    mockCheck.mockImplementation(async () => {
      order.push('check')
      return { ok: true }
    })
    await call()
    expect(order).toEqual(['claim', 'check'])
  })

  it('requests everything available when no amount is given', async () => {
    await call()
    expect(mockRequest).toHaveBeenCalledWith('seller-1', null)
  })

  it('still answers 201 when the check refuses, because the money is already claimed', async () => {
    mockCheck.mockResolvedValue({ ok: false, reason: 'Stripe could not be reached to verify this payout.' })
    const res = await call()
    expect(res.status).toBe(201)
    expect((await res.json()).payoutId).toBe(QUEUED.payoutId)
  })

  it('runs no check when the claim itself was refused', async () => {
    mockRequest.mockRejectedValue(new HttpError(409, 'Withdrawals can only be requested during the weekly withdrawal window.'))
    const res = await call()
    expect(res.status).toBe(409)
    expect(mockCheck).not.toHaveBeenCalled()
  })
})

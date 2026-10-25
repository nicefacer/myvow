/**
 * @jest-environment node
 */

/**
 * POST /api/refunds/digital: the guard, the rate limit, and that a policy
 * refusal reaches the buyer as its own status and reason rather than a 500.
 *
 * The library is covered against a real database in
 * digital-refund.integration.test.ts; here it is stubbed so the route's own
 * contract is what is under test. This is the only refund path a buyer can
 * trigger themselves, so the guard matters more than usual.
 */
export {}

const mockActor = jest.fn()
const mockLimit = jest.fn()
jest.mock('@/lib/course-builder/http', () => {
  class HttpError extends Error {
    readonly status: number
    constructor(status: number, message: string) {
      super(message)
      this.status = status
    }
  }
  return {
    HttpError,
    requireActor: (...a: unknown[]) => mockActor(...a),
    limitWrites: (...a: unknown[]) => mockLimit(...a),
    async parseBody(req: Request, schema: { safeParse: (v: unknown) => { success: boolean; data?: unknown } }) {
      const raw = await req.json().catch(() => undefined)
      if (raw === undefined) throw new HttpError(400, 'Expected a JSON body.')
      const parsed = schema.safeParse(raw)
      if (!parsed.success) throw new HttpError(400, 'Invalid body.')
      return parsed.data
    },
    async handle(fn: () => Promise<Response>) {
      try {
        return await fn()
      } catch (error) {
        const status = (error as { status?: number }).status ?? 500
        const { NextResponse } = require('next/server') as typeof import('next/server')
        return NextResponse.json({ error: (error as Error).message }, { status })
      }
    },
  }
})

const mockRefund = jest.fn()
jest.mock('@/lib/money/digital-refund', () => {
  class DigitalRefundRefused extends Error {
    readonly status: number
    readonly code: string
    constructor(code: string, status: number, message: string) {
      super(message)
      this.code = code
      this.status = status
    }
  }
  return {
    DigitalRefundRefused,
    refundDigitalPurchase: (...a: unknown[]) => mockRefund(...a),
  }
})

/* eslint-disable @typescript-eslint/no-require-imports */
const route = require('@/app/api/refunds/digital/route') as typeof import('@/app/api/refunds/digital/route')
const { DigitalRefundRefused } = require('@/lib/money/digital-refund') as {
  DigitalRefundRefused: new (code: string, status: number, message: string) => Error
}
/* eslint-enable @typescript-eslint/no-require-imports */

function call(body: unknown) {
  return route.POST(
    new Request('http://localhost/api/refunds/digital', { method: 'POST', body: JSON.stringify(body) })
  )
}

beforeEach(() => {
  mockActor.mockReset().mockResolvedValue({ userId: 'buyer-1', role: 'MEMBER' })
  mockLimit.mockReset()
  mockRefund.mockReset().mockResolvedValue({ refundId: 'r1', refundCents: 5_000, retainedFeeCents: 712, alreadyRefunded: false })
})

describe('POST /api/refunds/digital', () => {
  it('refunds the buyer own purchase and reports what was kept back', async () => {
    const res = await call({ surface: 'SHOP_ITEM', id: 'item-1' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, refundedCents: 5_000, retainedFeeCents: 712, alreadyRefunded: false })
    expect(mockRefund).toHaveBeenCalledWith({ surface: 'SHOP_ITEM', surfaceId: 'item-1', userId: 'buyer-1' })
  })

  it('passes the signed-in user, never one from the body', async () => {
    await call({ surface: 'SHOP_ITEM', id: 'item-1', userId: 'somebody-else' })
    expect(mockRefund).toHaveBeenCalledWith(expect.objectContaining({ userId: 'buyer-1' }))
  })

  it('refuses a caller with no session', async () => {
    const err = Object.assign(new Error('Sign in to continue.'), { status: 401 })
    mockActor.mockRejectedValue(err)
    expect((await call({ surface: 'SHOP_ITEM', id: 'item-1' })).status).toBe(401)
    expect(mockRefund).not.toHaveBeenCalled()
  })

  it('rate limits, because one click moves money', async () => {
    mockLimit.mockImplementation(() => {
      throw Object.assign(new Error('Too many changes in a short time. Wait a moment and try again.'), { status: 429 })
    })
    expect((await call({ surface: 'SHOP_ITEM', id: 'item-1' })).status).toBe(429)
    expect(mockRefund).not.toHaveBeenCalled()
  })

  it('refuses a surface it does not serve', async () => {
    for (const surface of ['ESCROW', 'COACH_ORDER', 'anything']) {
      expect((await call({ surface, id: 'x' })).status).toBe(400)
    }
    expect(mockRefund).not.toHaveBeenCalled()
  })

  it('turns a policy refusal into its own status and reason', async () => {
    mockRefund.mockRejectedValue(
      new DigitalRefundRefused('FINAL', 409, 'This digital purchase became final at 2026-12-01T16:00:00.000Z')
    )
    const res = await call({ surface: 'COURSE_SALE', id: 'sale-1' })
    expect(res.status).toBe(409)
    expect((await res.json()).error).toContain('became final at')
  })

  it('still reports an unexpected failure as a failure', async () => {
    mockRefund.mockRejectedValue(new Error('the database is down'))
    expect((await call({ surface: 'COURSE_SALE', id: 'sale-1' })).status).toBe(500)
  })
})

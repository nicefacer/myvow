/**
 * @jest-environment node
 */

/**
 * POST /api/admin/disputes/[claimId]/resolve: the admin guard, and that each
 * kind of refusal reaches the reviewer as its own answer rather than a 500.
 *
 * The decision itself moved into src/lib/disputes/settle.ts when the pipeline
 * grew to cover every surface (plan task B4), and is covered against a real
 * database in dispute-surfaces.integration.test.ts. What is under test here is
 * the route's own contract: who may call it, and what a refusal looks like.
 */
export {}

const mockSession = jest.fn()
jest.mock('next-auth', () => ({ getServerSession: (...a: unknown[]) => mockSession(...a) }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))

const mockFindUser = jest.fn()
jest.mock('@/lib/prisma', () => ({
  prisma: { user: { findUnique: (...a: unknown[]) => mockFindUser(...a) } },
}))

const mockResolve = jest.fn()
jest.mock('@/lib/disputes/settle', () => {
  class DisputeActionRefused extends Error {
    readonly status: number
    readonly code: string
    constructor(code: string, status: number, message: string) {
      super(message)
      this.code = code
      this.status = status
    }
  }
  return { DisputeActionRefused, resolveClaimAsAdmin: (...a: unknown[]) => mockResolve(...a) }
})
jest.mock('@/lib/escrow/ledger', () => {
  class EscrowChargedBackError extends Error {
    constructor(escrowId: string, disputeId: string | null) {
      super(`Escrow ${escrowId} was charged back by card dispute ${disputeId} and is frozen`)
      this.name = 'EscrowChargedBackError'
    }
  }
  return { EscrowChargedBackError }
})
jest.mock('@/lib/money/refund-band', () => {
  class RefundOutsideBandError extends Error {
    constructor(message: string) {
      super(message)
      this.name = 'RefundOutsideBandError'
    }
  }
  return { RefundOutsideBandError }
})

/* eslint-disable @typescript-eslint/no-require-imports */
const route = require('@/app/api/admin/disputes/[claimId]/resolve/route') as typeof import('@/app/api/admin/disputes/[claimId]/resolve/route')
const { DisputeActionRefused } = require('@/lib/disputes/settle') as {
  DisputeActionRefused: new (code: string, status: number, message: string) => Error
}
const { EscrowChargedBackError } = require('@/lib/escrow/ledger') as {
  EscrowChargedBackError: new (escrowId: string, disputeId: string | null) => Error
}
const { RefundOutsideBandError } = require('@/lib/money/refund-band') as {
  RefundOutsideBandError: new (message: string) => Error
}
/* eslint-enable @typescript-eslint/no-require-imports */

const CLAIM_ID = 'claim-1'
const NOTE = 'the brief and the delivery differ on two of the four items'

function call(body: unknown) {
  return route.POST(
    new Request('http://localhost/api/admin/disputes/claim-1/resolve', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ claimId: CLAIM_ID }) }
  )
}

beforeEach(() => {
  mockSession.mockReset().mockResolvedValue({ user: { email: 'admin@example.test' } })
  mockFindUser.mockReset().mockResolvedValue({ id: 'admin-1', role: 'ADMIN' })
  mockResolve.mockReset().mockResolvedValue({ status: 'RESOLVED', refundBps: 5_000, queuedRefundId: 'refund-1' })
})

describe('POST /api/admin/disputes/[claimId]/resolve', () => {
  it('refuses a caller who is not an administrator', async () => {
    mockSession.mockResolvedValue(null)
    expect((await call({ resolutionRefundBps: 0, note: NOTE })).status).toBe(401)

    mockSession.mockResolvedValue({ user: { email: 'member@example.test' } })
    for (const role of ['MEMBER', 'COACH', 'STAFF']) {
      mockFindUser.mockResolvedValue({ id: 'u', role })
      expect((await call({ resolutionRefundBps: 0, note: NOTE })).status).toBe(403)
    }
    expect(mockResolve).not.toHaveBeenCalled()
  })

  it('passes the decision to the library under the acting admin name', async () => {
    const res = await call({ resolutionRefundBps: 5_000, note: NOTE })
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ ok: true, refundBps: 5_000, queuedRefundId: 'refund-1' })
    expect(mockResolve).toHaveBeenCalledWith({
      claimId: CLAIM_ID,
      adminUserId: 'admin-1',
      refundBps: 5_000,
      note: NOTE,
      offerRematch: undefined,
    })
  })

  it('insists on an amount and a reason', async () => {
    for (const body of [{}, { resolutionRefundBps: 5_000 }, { note: NOTE }, { resolutionRefundBps: 5_000, note: 'short' }]) {
      expect((await call(body)).status).toBe(400)
    }
    expect(mockResolve).not.toHaveBeenCalled()
  })

  /** The band binds this desk as it binds the two parties (amendment M1). */
  it('refuses a figure outside the band with its reason', async () => {
    mockResolve.mockRejectedValue(new RefundOutsideBandError('A refund of 90% is outside the policy: 30% to 80%'))
    const res = await call({ resolutionRefundBps: 9_000, note: NOTE })
    expect(res.status).toBe(422)
    expect((await res.json()).error).toContain('outside the policy')
  })

  /**
   * A card dispute already emptied this purchase. A refusal with a reason, not
   * a failure: the outcome follows the card network, so the claim stays open
   * and the reviewer takes it to Stripe instead of retrying here.
   */
  it('refuses with 409 when a card dispute has frozen the money', async () => {
    mockResolve.mockRejectedValue(new EscrowChargedBackError('escrow-1', 'dp_123'))
    const res = await call({ resolutionRefundBps: 0, note: NOTE })
    expect(res.status).toBe(409)
    expect((await res.json()).error).toContain('frozen')
  })

  it('says so when the claim is still with the two parties', async () => {
    mockResolve.mockRejectedValue(
      new DisputeActionRefused('WRONG_STATE', 409, 'This claim is still with the buyer and the seller.')
    )
    const res = await call({ resolutionRefundBps: 5_000, note: NOTE })
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('WRONG_STATE')
  })

  it('still reports an unexpected failure as a failure', async () => {
    mockResolve.mockRejectedValue(new Error('the database is down'))
    const res = await call({ resolutionRefundBps: 5_000, note: NOTE })
    expect(res.status).toBe(500)
    expect((await res.json()).error).not.toContain('database is down')
  })
})

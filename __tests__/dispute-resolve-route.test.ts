/**
 * @jest-environment node
 */

/**
 * POST /api/admin/disputes/[claimId]/resolve: the admin guard, and the one
 * refusal that is not a failure.
 *
 * A card dispute that took the money before the escrow was released freezes it
 * and marks the row, and both money-movers then refuse it
 * (EscrowChargedBackError, covered against a real database in
 * escrow-lifecycle.integration.test.ts). This pins what the route does with
 * that refusal: 409 with the reason, the claim left open, and no resolution
 * recorded -- rather than the generic 500 that would send an administrator
 * back to retry a decision that can never apply.
 */
export {}

const mockSession = jest.fn()
jest.mock('next-auth', () => ({ getServerSession: (...a: unknown[]) => mockSession(...a) }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))

const mockFindUser = jest.fn()
const mockFindClaim = jest.fn()
const mockUpdateClaim = jest.fn()
jest.mock('@/lib/prisma', () => ({
  prisma: {
    user: { findUnique: (...a: unknown[]) => mockFindUser(...a) },
    disputeClaim: {
      findUnique: (...a: unknown[]) => mockFindClaim(...a),
      update: (...a: unknown[]) => mockUpdateClaim(...a),
    },
  },
}))

const mockRelease = jest.fn()
const mockRefund = jest.fn()
jest.mock('@/lib/escrow/ledger', () => {
  // A real class, so the route's instanceof check is the real one.
  class EscrowChargedBackError extends Error {
    readonly escrowId: string
    readonly disputeId: string | null
    constructor(escrowId: string, disputeId: string | null) {
      super(`Escrow ${escrowId} was charged back by card dispute ${disputeId} and is frozen`)
      this.name = 'EscrowChargedBackError'
      this.escrowId = escrowId
      this.disputeId = disputeId
    }
  }
  return {
    EscrowChargedBackError,
    releaseEscrow: (...a: unknown[]) => mockRelease(...a),
    refundEscrow: (...a: unknown[]) => mockRefund(...a),
  }
})
jest.mock('@/lib/escrow/stripe-gateway', () => ({ stripeGateway: {} }))
jest.mock('@/lib/encryption', () => ({
  encryptToBytes: (s: string) => Buffer.from(s),
  PHI_KEY_VERSION: 1,
}))

/* eslint-disable @typescript-eslint/no-require-imports */
const route = require('@/app/api/admin/disputes/[claimId]/resolve/route') as typeof import('@/app/api/admin/disputes/[claimId]/resolve/route')
const { EscrowChargedBackError } = require('@/lib/escrow/ledger') as {
  EscrowChargedBackError: new (escrowId: string, disputeId: string | null) => Error
}
/* eslint-enable @typescript-eslint/no-require-imports */

const CLAIM_ID = 'claim-1'
const ESCROW_ID = 'escrow-1'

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
  mockFindClaim.mockReset().mockResolvedValue({
    id: CLAIM_ID,
    escrowId: ESCROW_ID,
    status: 'AWAITING_REVIEW',
    claimType: 'QUALITY_SHORTFALL',
  })
  mockUpdateClaim.mockReset().mockResolvedValue({})
  mockRelease.mockReset().mockResolvedValue(undefined)
  mockRefund.mockReset().mockResolvedValue(undefined)
})

describe('POST /api/admin/disputes/[claimId]/resolve', () => {
  it('refuses a caller who is not an administrator', async () => {
    mockSession.mockResolvedValue(null)
    expect((await call({ resolutionRefundBps: 0, note: 'a reason that is long enough' })).status).toBe(401)

    mockSession.mockResolvedValue({ user: { email: 'member@example.test' } })
    mockFindUser.mockResolvedValue({ id: 'u', role: 'MEMBER' })
    expect((await call({ resolutionRefundBps: 0, note: 'a reason that is long enough' })).status).toBe(403)

    expect(mockRelease).not.toHaveBeenCalled()
    expect(mockRefund).not.toHaveBeenCalled()
  })

  it('releases on a no-refund decision and records who made it', async () => {
    const res = await call({ resolutionRefundBps: 0, note: 'the session was delivered as agreed' })
    expect(res.status).toBe(200)
    expect(mockRelease).toHaveBeenCalledTimes(1)
    expect(mockRefund).not.toHaveBeenCalled()
    expect(mockUpdateClaim.mock.calls[0][0].data).toMatchObject({
      status: 'RESOLVED',
      resolvedByUserId: 'admin-1',
      resolutionRefundBps: 0,
    })
  })

  it('refuses with 409 and the reason when a card dispute has frozen the escrow', async () => {
    const frozen = new EscrowChargedBackError(ESCROW_ID, 'dp_123')
    mockRelease.mockRejectedValue(frozen)

    const res = await call({ resolutionRefundBps: 0, note: 'the session was delivered as agreed' })

    expect(res.status).toBe(409)
    expect((await res.json()).error).toContain('frozen')
    // The claim stays open: there is no money to decide until the network says
    // who kept it, and a RESOLVED claim would hide that from the queue.
    expect(mockUpdateClaim).not.toHaveBeenCalled()
  })

  it('refuses a figure outside the band, and moves no money (amendment M1)', async () => {
    for (const bps of [1, 2_999, 8_001, 9_999]) {
      const res = await call({ resolutionRefundBps: bps, note: 'a reason that is long enough' })
      expect(res.status).toBe(422)
      expect((await res.json()).error).toContain('outside the policy')
    }
    expect(mockRelease).not.toHaveBeenCalled()
    expect(mockRefund).not.toHaveBeenCalled()
    expect(mockUpdateClaim).not.toHaveBeenCalled()
  })

  it('accepts the band edges and the two outcomes outside it', async () => {
    for (const bps of [0, 3_000, 8_000, 10_000]) {
      const res = await call({ resolutionRefundBps: bps, note: 'a reason that is long enough' })
      expect(res.status).toBe(200)
    }
  })

  it('refuses a refund decision the same way', async () => {
    mockRefund.mockRejectedValue(new EscrowChargedBackError(ESCROW_ID, 'dp_123'))

    const res = await call({ resolutionRefundBps: 5_000, note: 'half back, the work was partly done' })

    expect(res.status).toBe(409)
    expect(mockUpdateClaim).not.toHaveBeenCalled()
  })

  it('still reports an ordinary failure as a failure', async () => {
    mockRelease.mockRejectedValue(new Error('Stripe is down'))

    const res = await call({ resolutionRefundBps: 0, note: 'the session was delivered as agreed' })

    expect(res.status).toBe(500)
    expect((await res.json()).error).not.toContain('Stripe is down')
    expect(mockUpdateClaim).not.toHaveBeenCalled()
  })
})

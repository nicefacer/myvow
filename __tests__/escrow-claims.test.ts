import {
  assertClaimBounds,
  canFileClaim,
  isOpenClaim,
  OPEN_CLAIM_STATUSES,
  type ClaimTypeName,
} from '@/lib/escrow/claims'

describe('assertClaimBounds', () => {
  // Amendment M1: an attended job is settled inside the band, a refund of 30%
  // to 80%, so a quality shortfall is filed inside it too. The old bound was
  // 1 to 7000 bps, which let a buyer ask for a token 1% and capped them below
  // what the policy now allows them to recover.
  it('accepts a quality shortfall inside the band', () => {
    for (const bps of [3000, 3500, 5000, 8000]) {
      expect(() => assertClaimBounds('QUALITY_SHORTFALL', bps)).not.toThrow()
    }
  })

  it('rejects a quality shortfall below the floor or above the ceiling', () => {
    for (const bps of [0, 1, 2999, 8001, 9999, 10000]) {
      expect(() => assertClaimBounds('QUALITY_SHORTFALL', bps)).toThrow()
    }
  })

  // Both extremes are real outcomes, and neither is a quality shortfall: work
  // that was not attended at all, or whose instructions were ignored, is a
  // scope failure, and work completed as agreed is a denied claim.
  it('names the band in the refusal, so a buyer is told what to ask for', () => {
    expect(() => assertClaimBounds('QUALITY_SHORTFALL', 10000)).toThrow(/30%/)
    expect(() => assertClaimBounds('QUALITY_SHORTFALL', 10000)).toThrow(/80%/)
  })

  // A counselor who took work they could not deliver owes the whole fee back.
  it('allows a scope failure up to 100%', () => {
    expect(() => assertClaimBounds('SCOPE_FAILURE', 10000)).not.toThrow()
  })

  it('requires misrepresentation to be exactly 100%', () => {
    expect(() => assertClaimBounds('MISREPRESENTATION', 10000)).not.toThrow()
    expect(() => assertClaimBounds('MISREPRESENTATION', 5000)).toThrow()
  })

  it('rejects a rate outside 0..10000 for every type', () => {
    for (const t of ['SCOPE_FAILURE', 'QUALITY_SHORTFALL', 'MISREPRESENTATION'] as ClaimTypeName[]) {
      expect(() => assertClaimBounds(t, -1)).toThrow()
      expect(() => assertClaimBounds(t, 10001)).toThrow()
    }
  })

  it('rejects a non-integer rate', () => {
    expect(() => assertClaimBounds('QUALITY_SHORTFALL', 3500.5)).toThrow()
  })
})

describe('canFileClaim', () => {
  const now = new Date('2026-09-01T12:00:00Z')

  it('allows a claim while held and inside the window', () => {
    expect(
      canFileClaim({ status: 'HELD', autoReleaseAt: new Date('2026-09-01T13:00:00Z') }, now)
    ).toBe(true)
  })

  // The whole point of "payment is finalized on release".
  it('refuses a claim once released', () => {
    expect(canFileClaim({ status: 'RELEASED', autoReleaseAt: null }, now)).toBe(false)
  })

  it('refuses a claim after the window has elapsed', () => {
    expect(
      canFileClaim({ status: 'HELD', autoReleaseAt: new Date('2026-09-01T11:00:00Z') }, now)
    ).toBe(false)
  })

  it('refuses a second claim while one is open', () => {
    expect(canFileClaim({ status: 'DISPUTED', autoReleaseAt: null }, now)).toBe(false)
  })

  it('refuses a claim before the counselor has marked delivery', () => {
    expect(canFileClaim({ status: 'HELD', autoReleaseAt: null }, now)).toBe(false)
  })
})

/**
 * The open set is the escrow freeze (plan task B1). It decides whether a
 * chargeback MyVow wins may return an escrow to its release path, so a claim
 * waiting on the BUYER has to count as open: if it did not, the freeze would
 * lift while they were still deciding and the money could release under them.
 */
describe('OPEN_CLAIM_STATUSES', () => {
  it('includes every state that is still waiting on somebody', () => {
    expect([...OPEN_CLAIM_STATUSES].sort()).toEqual(
      ['AWAITING_CLIENT', 'AWAITING_COUNSELOR', 'AWAITING_REVIEW'].sort()
    )
  })

  it('counts a claim awaiting the buyer as open', () => {
    expect(isOpenClaim({ status: 'AWAITING_CLIENT' })).toBe(true)
  })

  it('counts neither ending as open, and tolerates no claim at all', () => {
    expect(isOpenClaim({ status: 'RESOLVED' })).toBe(false)
    expect(isOpenClaim({ status: 'WITHDRAWN' })).toBe(false)
    expect(isOpenClaim(null)).toBe(false)
    expect(isOpenClaim(undefined)).toBe(false)
  })
})

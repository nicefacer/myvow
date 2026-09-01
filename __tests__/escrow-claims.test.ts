import { assertClaimBounds, canFileClaim, type ClaimTypeName } from '@/lib/escrow/claims'

describe('assertClaimBounds', () => {
  it('accepts a quality shortfall inside 1..7000 bps', () => {
    for (const bps of [1, 3500, 7000]) {
      expect(() => assertClaimBounds('QUALITY_SHORTFALL', bps)).not.toThrow()
    }
  })

  it('rejects a quality shortfall of zero or above 70%', () => {
    expect(() => assertClaimBounds('QUALITY_SHORTFALL', 0)).toThrow()
    expect(() => assertClaimBounds('QUALITY_SHORTFALL', 7001)).toThrow()
    expect(() => assertClaimBounds('QUALITY_SHORTFALL', 10000)).toThrow()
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

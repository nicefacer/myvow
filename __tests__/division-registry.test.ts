import { DIVISIONS, requireLiveDivision } from '@/lib/divisions/registry'

describe('the registry', () => {
  it('declares all twelve divisions', () => {
    expect(DIVISIONS).toHaveLength(12)
  })

  it('has unique ids', () => {
    const ids = DIVISIONS.map((d) => d.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('marks exactly one division live for v1', () => {
    expect(DIVISIONS.filter((d) => d.status === 'LIVE').map((d) => d.id)).toEqual([
      'marriage_family',
    ])
  })

  it('gives every division at least one compliance regime', () => {
    for (const d of DIVISIONS) expect(d.compliance.length).toBeGreaterThan(0)
  })

  it('gives every division a version', () => {
    for (const d of DIVISIONS) expect(d.version).toMatch(/^\d\.0$/)
  })
})

describe('requireLiveDivision', () => {
  it('returns the live division', () => {
    expect(requireLiveDivision('marriage_family').safetyPriority).toBe('DOMESTIC_VIOLENCE')
  })

  it('refuses a planned division by name and version', () => {
    expect(() => requireLiveDivision('youth_mental_health')).toThrow(/not yet activated/i)
    expect(() => requireLiveDivision('youth_mental_health')).toThrow(/2\.0/)
  })

  it('refuses an unknown division', () => {
    expect(() => requireLiveDivision('nope')).toThrow(/unknown division/i)
  })

  // COPPA, FERPA and 42 CFR Part 2 carry obligations this codebase has not
  // built -- verifiable parental consent, district tenancy, a cryptographically
  // separate partition. Shipping those divisions must be a deliberate act, not
  // a config flip.
  it('keeps the divisions with unbuilt compliance obligations planned', () => {
    for (const id of ['youth_mental_health', 'addiction_recovery', 'school_counseling']) {
      expect(DIVISIONS.find((d) => d.id === id)!.status).toBe('PLANNED')
    }
  })
})

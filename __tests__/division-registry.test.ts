import { DIVISIONS, requireLiveDivision } from '@/lib/divisions/registry'
import { MILESTONES } from '@/lib/roadmap-content'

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

// The roadmap page resolves milestone entries against the registry, so an id
// that does not exist would render a blank row rather than failing loudly.
describe('milestones line up with the registry', () => {
  it('references only ids that exist', () => {
    const ids = new Set(DIVISIONS.map((d) => d.id))
    for (const m of MILESTONES) {
      for (const id of m.divisionIds) expect(ids.has(id)).toBe(true)
    }
  })

  it('covers every division exactly once', () => {
    const listed = MILESTONES.flatMap((m) => [...m.divisionIds])
    expect(listed).toHaveLength(DIVISIONS.length)
    expect(new Set(listed).size).toBe(DIVISIONS.length)
  })

  it('places each division in the milestone matching its version', () => {
    for (const m of MILESTONES) {
      for (const id of m.divisionIds) {
        expect(DIVISIONS.find((d) => d.id === id)!.version).toBe(m.version)
      }
    }
  })
})

// The build blueprint lives here rather than in a document, so the protected
// roadmap page and the code can never disagree about what a division needs.
describe('build blueprint', () => {
  it('gives every division its data sources', () => {
    for (const d of DIVISIONS) expect(d.dataSources.length).toBeGreaterThan(0)
  })

  it('gives every division a named guardrail', () => {
    for (const d of DIVISIONS) expect(d.guardrail.length).toBeGreaterThan(20)
  })

  it('gives every division its schema extensions', () => {
    for (const d of DIVISIONS) expect(d.schemaExtensions.length).toBeGreaterThan(0)
  })

  it('records the compliance obligations that make a division expensive', () => {
    const byId = Object.fromEntries(DIVISIONS.map((d) => [d.id, d]))
    expect(byId.youth_mental_health.compliance).toContain('COPPA')
    expect(byId.addiction_recovery.compliance).toContain('42 CFR Part 2')
    expect(byId.school_counseling.compliance).toContain('FERPA')
  })

  // The blueprint is confidential product strategy. It is rendered by the
  // password-protected roadmap page and must not be imported anywhere else.
  it('is the shape the protected page renders', () => {
    const d = DIVISIONS[0]
    expect(Object.keys(d).sort()).toEqual(
      [
        'compliance',
        'dataSources',
        'guardrail',
        'id',
        'safetyPriority',
        'schemaExtensions',
        'status',
        'title',
        'version',
      ].sort()
    )
  })
})

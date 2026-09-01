import {
  regionForCountry,
  requiresLocalResidency,
  assertSameRegion,
  COUNTRIES_REQUIRING_LOCAL_RESIDENCY,
} from '@/lib/residency/regions'

describe('regionForCountry', () => {
  it('maps Sub-Saharan markets to the African region', () => {
    for (const country of ['KE', 'NG', 'ZA', 'GH', 'UG', 'TZ']) {
      expect(regionForCountry(country)).toBe('AFRICA_SOUTH')
    }
  })

  it('maps the launch market to US_EAST', () => {
    expect(regionForCountry('US')).toBe('US_EAST')
  })

  // A decision, not a surprise: an unrecognised country lands in the only
  // deployment that exists.
  it('resolves an unmapped country to US_EAST', () => {
    expect(regionForCountry('JP')).toBe('US_EAST')
    expect(regionForCountry('XX')).toBe('US_EAST')
  })

  it('resolves a missing country to US_EAST', () => {
    expect(regionForCountry(null)).toBe('US_EAST')
    expect(regionForCountry('')).toBe('US_EAST')
  })

  it('normalises casing and whitespace', () => {
    expect(regionForCountry('ke')).toBe('AFRICA_SOUTH')
    expect(regionForCountry(' Ke ')).toBe('AFRICA_SOUTH')
  })
})

describe('requiresLocalResidency', () => {
  // Kenya's DPA 2019 and Nigeria's NDPA 2023 both condition transfer abroad.
  // Removing either from this list should be a deliberate act.
  it('flags Kenya and Nigeria', () => {
    expect(requiresLocalResidency('KE')).toBe(true)
    expect(requiresLocalResidency('NG')).toBe(true)
  })

  it('does not flag the launch market', () => {
    expect(requiresLocalResidency('US')).toBe(false)
  })

  it('does not flag an unknown or missing country', () => {
    expect(requiresLocalResidency('XX')).toBe(false)
    expect(requiresLocalResidency(null)).toBe(false)
  })

  it('the list contains at least Kenya and Nigeria', () => {
    expect(COUNTRIES_REQUIRING_LOCAL_RESIDENCY).toContain('KE')
    expect(COUNTRIES_REQUIRING_LOCAL_RESIDENCY).toContain('NG')
  })
})

describe('assertSameRegion', () => {
  it('passes when both sides match', () => {
    expect(() => assertSameRegion('US_EAST', 'US_EAST')).not.toThrow()
  })

  it('throws on a mismatch', () => {
    expect(() => assertSameRegion('US_EAST', 'AFRICA_SOUTH')).toThrow()
  })
})

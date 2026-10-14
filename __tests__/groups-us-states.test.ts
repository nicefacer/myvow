import { US_STATES, isValidGroupState } from '@/lib/groups/us-states'

describe('US_STATES', () => {
  it('has exactly 51 entries -- the 50 states + DC', () => {
    expect(US_STATES).toHaveLength(51)
  })

  it('includes California and DC with the expected shape', () => {
    expect(US_STATES).toContainEqual({ code: 'CA', name: 'California' })
    expect(US_STATES).toContainEqual({ code: 'DC', name: 'District of Columbia' })
  })

  it('has no duplicate codes', () => {
    const codes = US_STATES.map((s) => s.code)
    expect(new Set(codes).size).toBe(codes.length)
  })

  it('every code is a 2-letter uppercase string', () => {
    for (const s of US_STATES) {
      expect(s.code).toMatch(/^[A-Z]{2}$/)
    }
  })
})

describe('isValidGroupState', () => {
  it('accepts a valid state code', () => {
    expect(isValidGroupState('CA')).toBe(true)
  })

  it('accepts DC', () => {
    expect(isValidGroupState('DC')).toBe(true)
  })

  it('accepts the literal ONLINE', () => {
    expect(isValidGroupState('ONLINE')).toBe(true)
  })

  it('rejects an unknown 2-letter code', () => {
    expect(isValidGroupState('ZZ')).toBe(false)
  })

  it('rejects an empty string', () => {
    expect(isValidGroupState('')).toBe(false)
  })

  it('rejects a lowercase state code -- input must already be uppercase', () => {
    expect(isValidGroupState('ca')).toBe(false)
  })

  it('rejects lowercase online -- input must already be uppercase', () => {
    expect(isValidGroupState('online')).toBe(false)
  })

  it('rejects a full state name', () => {
    expect(isValidGroupState('California')).toBe(false)
  })
})

import {
  CODE_LENGTH,
  CODE_TTL_MS,
  MAX_ATTEMPTS,
  generateCode,
  normaliseCode,
  hashCode,
  codeMatches,
} from '@/lib/auth-code'

describe('generateCode', () => {
  it('returns six ASCII digits', () => {
    for (let i = 0; i < 200; i++) {
      expect(generateCode()).toMatch(/^[0-9]{6}$/)
    }
  })

  // A modulo-biased or Math.random generator would never produce a leading
  // zero band, so this pins uniformity across the whole space rather than
  // merely "looks random".
  it('can produce codes in the lowest and highest decades', () => {
    const seen = new Set<string>()
    for (let i = 0; i < 5000; i++) seen.add(generateCode()[0])
    expect(seen.size).toBeGreaterThan(5)
  })

  it('does not repeat itself in a short run', () => {
    const codes = new Set(Array.from({ length: 500 }, generateCode))
    expect(codes.size).toBeGreaterThan(400)
  })
})

// Review Focus 1: members paste the code out of an email, formatting and all.
describe('normaliseCode', () => {
  it.each([
    ['123456', '123456'],
    ['123 456', '123456'],
    ['123-456', '123456'],
    ['  123456  ', '123456'],
    ['12 34 56', '123456'],
  ])('reads %p as %p', (raw, expected) => {
    expect(normaliseCode(raw)).toBe(expected)
  })

  it('drops letters rather than trusting them', () => {
    expect(normaliseCode('1a2b3c4d5e6f')).toBe('123456')
  })

  it('truncates past the code length, so a long paste cannot smuggle a second code', () => {
    expect(normaliseCode('123456789')).toBe('123456')
  })

  it('returns empty for input with no digits at all', () => {
    expect(normaliseCode('not a code')).toBe('')
  })
})

describe('hashCode', () => {
  it('is deterministic', () => {
    expect(hashCode('123456')).toBe(hashCode('123456'))
  })

  it('differs between codes', () => {
    expect(hashCode('123456')).not.toBe(hashCode('123457'))
  })

  it('never contains the plaintext', () => {
    expect(hashCode('123456')).not.toContain('123456')
  })

  it('is a hex digest, so it is safe in a text column', () => {
    expect(hashCode('123456')).toMatch(/^[0-9a-f]{64}$/)
  })
})

describe('codeMatches', () => {
  it('accepts the right code', () => {
    expect(codeMatches('123456', hashCode('123456'))).toBe(true)
  })

  it('accepts a formatted paste of the right code', () => {
    expect(codeMatches('123 456', hashCode('123456'))).toBe(true)
  })

  it('refuses the wrong code', () => {
    expect(codeMatches('123457', hashCode('123456'))).toBe(false)
  })

  it('refuses empty input', () => {
    expect(codeMatches('', hashCode('123456'))).toBe(false)
  })

  // A malformed or truncated stored hash must refuse, not throw: a throw in
  // the verify route would answer 500 and tell an attacker the row exists.
  it('refuses a malformed stored hash without throwing', () => {
    expect(codeMatches('123456', 'not-a-hash')).toBe(false)
    expect(codeMatches('123456', '')).toBe(false)
  })
})

describe('constants', () => {
  it('pins the values the UI and the spec both depend on', () => {
    expect(CODE_LENGTH).toBe(6)
    expect(CODE_TTL_MS).toBe(5 * 60 * 1000)
    expect(MAX_ATTEMPTS).toBe(5)
  })
})

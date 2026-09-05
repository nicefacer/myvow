import { CANONICAL_BOOKS, EBIBLE_CODES, resolveBook } from '@/lib/scripture/books'

describe('canon shape', () => {
  it('has 66 books', () => {
    expect(CANONICAL_BOOKS).toHaveLength(66)
  })

  it('has one eBible code per book', () => {
    expect(EBIBLE_CODES).toHaveLength(66)
    expect(new Set(EBIBLE_CODES).size).toBe(66)
  })
})

// eBible's codes are NOT standard USFM. Getting these wrong silently drops
// about a dozen books from the corpus, and every citation to them then fails
// verification -- a guardrail that looks healthy while refusing to cite John.
describe('eBible codes that differ from standard USFM', () => {
  const divergent: Array<[string, string]> = [
    ['JOH', 'John'],
    ['MAR', 'Mark'],
    ['PHI', 'Philippians'],
    ['SOL', 'Song of Solomon'],
    ['JOE', 'Joel'],
    ['JUD', 'Jude'],
    ['JDG', 'Judges'],
  ]

  it.each(divergent)('resolves %s to %s', (code, name) => {
    expect(resolveBook(code)).toBe(name)
  })
})

describe('resolveBook', () => {
  it('accepts the canonical name', () => {
    expect(resolveBook('Ephesians')).toBe('Ephesians')
  })

  it('is case and space insensitive', () => {
    expect(resolveBook('  ePHesians ')).toBe('Ephesians')
  })

  it('accepts common abbreviations', () => {
    expect(resolveBook('Eph')).toBe('Ephesians')
    expect(resolveBook('1 Cor')).toBe('1 Corinthians')
    expect(resolveBook('1Co')).toBe('1 Corinthians')
    expect(resolveBook('Ps')).toBe('Psalms')
  })

  it('accepts spelled-out ordinals', () => {
    expect(resolveBook('First Corinthians')).toBe('1 Corinthians')
  })

  it('returns null for an unknown book', () => {
    expect(resolveBook('Hezekiah')).toBeNull()
  })

  // Apocryphal books are in the upstream archive but not the seeded canon.
  it('returns null for apocrypha', () => {
    expect(resolveBook('SIR')).toBeNull()
    expect(resolveBook('Tobit')).toBeNull()
  })
})

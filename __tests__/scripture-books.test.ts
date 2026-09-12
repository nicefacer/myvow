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
    ['JOH', 'John'], // USFM: JHN
    ['MAR', 'Mark'], // USFM: MRK
    ['PHI', 'Philippians'], // USFM: PHP
    ['SOL', 'Song of Solomon'], // USFM: SNG
    ['JOE', 'Joel'], // USFM: JOL
  ]

  it.each(divergent)('resolves %s to %s', (code, name) => {
    expect(resolveBook(code)).toBe(name)
  })

  // JUD and JDG are the same in both schemes. Included because they are the
  // pair most often confused with each other, not because eBible differs.
  it('keeps Jude and Judges apart', () => {
    expect(resolveBook('JUD')).toBe('Jude')
    expect(resolveBook('JDG')).toBe('Judges')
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

describe('alias ambiguity', () => {
  // 'hb' is ambiguous between Habakkuk and Hebrews, so it belongs to neither.
  // Before this was fixed, the lookup map's flatMap construction let Hebrews
  // silently shadow Habakkuk -- a wrong confident answer, which is the one
  // failure mode this module exists to avoid.
  it('returns null for an ambiguous abbreviation rather than picking one', () => {
    expect(resolveBook('hb')).toBeNull()
    expect(resolveBook('Hb')).toBeNull()
  })

  it('still resolves both books by their unambiguous forms', () => {
    expect(resolveBook('Hab')).toBe('Habakkuk')
    expect(resolveBook('HAB')).toBe('Habakkuk')
    expect(resolveBook('Heb')).toBe('Hebrews')
    expect(resolveBook('HEB')).toBe('Hebrews')
  })

  // The module refuses to load on a duplicate spelling, so this is really a
  // test that importing it at all still works. Kept explicit because the
  // guarantee is easy to delete by accident.
  it('loads without a collision', () => {
    expect(() => require('@/lib/scripture/books')).not.toThrow()
  })
})

describe('ordinal spellings', () => {
  // The scanner is asked about all of these. Before this, "1st John 4:8"
  // resolved to John -- the wrong book, stated confidently.
  it.each([
    ['1st John', '1 John'],
    ['2nd Timothy', '2 Timothy'],
    ['3rd John', '3 John'],
    ['1ST JOHN', '1 John'],
    ['First John', '1 John'],
    ['FIRST JOHN', '1 John'],
    ['first john', '1 John'],
    ['I John', '1 John'],
    ['ii Timothy', '2 Timothy'],
    ['III John', '3 John'],
  ])('resolves %j to %s', (input, expected) => {
    expect(resolveBook(input)).toBe(expected)
  })
})

describe('alternate names', () => {
  it('accepts Song of Songs', () => {
    expect(resolveBook('Song of Songs')).toBe('Song of Solomon')
    expect(resolveBook('SONG OF SONGS')).toBe('Song of Solomon')
    expect(resolveBook('song of songs')).toBe('Song of Solomon')
  })

  it('still accepts Song of Solomon in every case', () => {
    expect(resolveBook('SONG OF SOLOMON')).toBe('Song of Solomon')
    expect(resolveBook('song of solomon')).toBe('Song of Solomon')
  })
})

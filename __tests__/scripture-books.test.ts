import { booksForCanon, codesForCanon, resolveBook } from '@/lib/scripture/books'

describe('canon shape', () => {
  it('has 66 books', () => {
    expect(booksForCanon('PROTESTANT')).toHaveLength(66)
  })

  it('has one eBible code per book', () => {
    expect(codesForCanon('PROTESTANT')).toHaveLength(66)
    expect(new Set(codesForCanon('PROTESTANT')).size).toBe(66)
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
    expect(resolveBook(code, 'PROTESTANT')).toBe(name)
  })

  // JUD and JDG are the same in both schemes. Included because they are the
  // pair most often confused with each other, not because eBible differs.
  it('keeps Jude and Judges apart', () => {
    expect(resolveBook('JUD', 'PROTESTANT')).toBe('Jude')
    expect(resolveBook('JDG', 'PROTESTANT')).toBe('Judges')
  })
})

describe('resolveBook', () => {
  it('accepts the canonical name', () => {
    expect(resolveBook('Ephesians', 'PROTESTANT')).toBe('Ephesians')
  })

  it('is case and space insensitive', () => {
    expect(resolveBook('  ePHesians ', 'PROTESTANT')).toBe('Ephesians')
  })

  it('accepts common abbreviations', () => {
    expect(resolveBook('Eph', 'PROTESTANT')).toBe('Ephesians')
    expect(resolveBook('1 Cor', 'PROTESTANT')).toBe('1 Corinthians')
    expect(resolveBook('1Co', 'PROTESTANT')).toBe('1 Corinthians')
    expect(resolveBook('Ps', 'PROTESTANT')).toBe('Psalms')
  })

  it('accepts spelled-out ordinals', () => {
    expect(resolveBook('First Corinthians', 'PROTESTANT')).toBe('1 Corinthians')
  })

  it('returns null for an unknown book', () => {
    expect(resolveBook('Hezekiah', 'PROTESTANT')).toBeNull()
  })

  // Apocryphal books are in the upstream archive but not the seeded canon.
  it('returns null for apocrypha', () => {
    expect(resolveBook('SIR', 'PROTESTANT')).toBeNull()
    expect(resolveBook('Tobit', 'PROTESTANT')).toBeNull()
  })
})

describe('alias ambiguity', () => {
  // 'hb' is ambiguous between Habakkuk and Hebrews, so it belongs to neither.
  // Before this was fixed, the lookup map's flatMap construction let Hebrews
  // silently shadow Habakkuk -- a wrong confident answer, which is the one
  // failure mode this module exists to avoid.
  it('returns null for an ambiguous abbreviation rather than picking one', () => {
    expect(resolveBook('hb', 'PROTESTANT')).toBeNull()
    expect(resolveBook('Hb', 'PROTESTANT')).toBeNull()
  })

  it('still resolves both books by their unambiguous forms', () => {
    expect(resolveBook('Hab', 'PROTESTANT')).toBe('Habakkuk')
    expect(resolveBook('HAB', 'PROTESTANT')).toBe('Habakkuk')
    expect(resolveBook('Heb', 'PROTESTANT')).toBe('Hebrews')
    expect(resolveBook('HEB', 'PROTESTANT')).toBe('Hebrews')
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
    expect(resolveBook(input, 'PROTESTANT')).toBe(expected)
  })
})

describe('alternate names', () => {
  it('accepts Song of Songs', () => {
    expect(resolveBook('Song of Songs', 'PROTESTANT')).toBe('Song of Solomon')
    expect(resolveBook('SONG OF SONGS', 'PROTESTANT')).toBe('Song of Solomon')
    expect(resolveBook('song of songs', 'PROTESTANT')).toBe('Song of Solomon')
  })

  it('still accepts Song of Solomon in every case', () => {
    expect(resolveBook('SONG OF SOLOMON', 'PROTESTANT')).toBe('Song of Solomon')
    expect(resolveBook('song of solomon', 'PROTESTANT')).toBe('Song of Solomon')
  })
})

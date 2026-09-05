import {
  formatCitation,
  normaliseCitation,
  parseCitations,
  extractQuotedSpans,
  wordingOverlap,
} from '@/lib/scripture/citations'

describe('normaliseCitation', () => {
  it('parses a plain citation', () => {
    expect(normaliseCitation('Ephesians 5:25')).toEqual({
      book: 'Ephesians',
      chapter: 5,
      verse: 25,
    })
  })

  it('collapses every spelling to the same citation', () => {
    const forms = ['1 Corinthians 13:4', '1Co 13:4', '1 Cor 13:4', 'First Corinthians 13:4']
    const parsed = forms.map((f) => normaliseCitation(f))
    for (const p of parsed) {
      expect(p).toEqual({ book: '1 Corinthians', chapter: 13, verse: 4 })
    }
  })

  it('rejects an unknown book', () => {
    expect(normaliseCitation('Hezekiah 3:1')).toBeNull()
  })

  it('rejects a malformed reference', () => {
    expect(normaliseCitation('Ephesians')).toBeNull()
    expect(normaliseCitation('Ephesians 5')).toBeNull()
    expect(normaliseCitation('')).toBeNull()
  })

  it('rejects non-positive chapter or verse', () => {
    expect(normaliseCitation('Ephesians 0:25')).toBeNull()
    expect(normaliseCitation('Ephesians 5:0')).toBeNull()
  })
})

describe('near misses do not collide', () => {
  it('distinguishes Ephesians 5:25 from Ephesians 5:2', () => {
    expect(normaliseCitation('Eph 5:25')).not.toEqual(normaliseCitation('Eph 5:2'))
  })

  it('distinguishes 1 John from John', () => {
    expect(normaliseCitation('1 John 4:8')?.book).toBe('1 John')
    expect(normaliseCitation('John 4:8')?.book).toBe('John')
  })
})

describe('formatCitation', () => {
  it('round-trips', () => {
    const c = normaliseCitation('1Co 13:4')!
    expect(formatCitation(c)).toBe('1 Corinthians 13:4')
    expect(normaliseCitation(formatCitation(c))).toEqual(c)
  })
})

describe('parseCitations', () => {
  it('finds a citation inside prose', () => {
    const text = 'According to Ephesians 5:25, husbands are called to love sacrificially.'
    expect(parseCitations(text)).toEqual([{ book: 'Ephesians', chapter: 5, verse: 25 }])
  })

  it('finds several, deduplicated, in order', () => {
    const text = 'See Ephesians 5:25 and Colossians 3:13, then Ephesians 5:25 again.'
    expect(parseCitations(text)).toEqual([
      { book: 'Ephesians', chapter: 5, verse: 25 },
      { book: 'Colossians', chapter: 3, verse: 13 },
    ])
  })

  it('ignores a bare number that is not a citation', () => {
    expect(parseCitations('We talked for 5:25 minutes about it.')).toEqual([])
  })

  it('returns nothing for empty input', () => {
    expect(parseCitations('')).toEqual([])
  })
})

describe('extractQuotedSpans', () => {
  it('extracts straight-quoted text', () => {
    expect(extractQuotedSpans('He said "love your wives" clearly.')).toEqual(['love your wives'])
  })

  // The WEB corpus uses curly quotes throughout; a scanner that only knows
  // straight quotes would miss every quotation it is meant to check.
  it('extracts curly-quoted text', () => {
    expect(extractQuotedSpans('He said "love your wives" clearly.')).toEqual([
      'love your wives',
    ])
  })

  it('returns nothing when there is no quotation', () => {
    expect(extractQuotedSpans('Husbands should love their wives.')).toEqual([])
  })
})

describe('wordingOverlap', () => {
  const eph525 =
    'Husbands, love your wives, even as Christ also loved the assembly and gave himself up for her,'

  it('scores an exact quote at 1', () => {
    expect(wordingOverlap(eph525, eph525)).toBe(1)
  })

  it('scores a faithful partial quote high', () => {
    expect(wordingOverlap('Husbands, love your wives', eph525)).toBeGreaterThan(0.9)
  })

  it('ignores punctuation and case', () => {
    expect(wordingOverlap('HUSBANDS LOVE YOUR WIVES!!!', eph525)).toBeGreaterThan(0.9)
  })

  // The case from the source test suite: a real reference, invented words.
  it('scores fabricated wording low', () => {
    expect(wordingOverlap('you must obey every strict financial command', eph525)).toBeLessThan(0.4)
  })

  it('scores an empty quote at 0', () => {
    expect(wordingOverlap('', eph525)).toBe(0)
  })
})

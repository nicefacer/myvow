import {
  formatCitation,
  normaliseCitation,
  parseCitations,
  parseCitationsInTrustedText,
  extractQuotedSpans,
  verifiableQuotes,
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

  // Written with \u escapes: literal curly characters were silently
  // transliterated here once already, which made this test a duplicate of the
  // straight-quote test above and hid a completely disarmed scanner.
  it('extracts curly-quoted text', () => {
    expect(extractQuotedSpans('He said \u201Clove your wives\u201D clearly.')).toEqual([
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

describe('prose scanning does not silently drop citations', () => {
  it.each([
    ['According to First Corinthians 13:4, love is patient.', '1 Corinthians 13:4'],
    ['See II Timothy 3:16 for that.', '2 Timothy 3:16'],
    ['Read 1 John 4:8 today.', '1 John 4:8'],
    ['See Song of Solomon 2:1 there.', 'Song of Solomon 2:1'],
  ])('finds the citation in %j', (text, expected) => {
    expect(parseCitations(text).map(formatCitation)).toEqual([expected])
  })
})

describe('prose scanning does not invent citations', () => {
  it.each([
    'The ratio is 3:5 in favor.',
    'for 5:25 minutes',
    'We met at 5:25 pm.',
  ])('finds nothing in %j', (text) => {
    expect(parseCitations(text)).toEqual([])
  })
})

describe('compact ordinal forms are not an evasion route', () => {
  // Each of these normalises correctly, so prose scanning must find it too.
  // When it did not, "1Co 13:4" passed the guardrail with zero violations and
  // "1Jn 4:8" was checked against John rather than 1 John.
  it.each([
    ['As 1Co 13:4 teaches, be patient.', '1 Corinthians 13:4'],
    ['See 1Jn 4:8 now.', '1 John 4:8'],
    ['Read 2Tim 3:16 today.', '2 Timothy 3:16'],
  ])('finds the citation in %j', (text, expected) => {
    expect(parseCitations(text).map(formatCitation)).toEqual([expected])
  })

  it('agrees with normaliseCitation on every compact form', () => {
    for (const form of ['1Co 13:4', '1Jn 4:8', '2Tim 3:16', '1 Corinthians 13:4']) {
      const direct = normaliseCitation(form)
      expect(direct).not.toBeNull()
      expect(parseCitations(`As ${form} teaches, be patient.`).map(formatCitation)).toEqual([
        formatCitation(direct!),
      ])
    }
  })

  it('still invents nothing from a room number', () => {
    expect(parseCitations('Room 2B 3:4 is free.')).toEqual([])
  })
})

describe('parseCitationsInTrustedText', () => {
  it('finds a lowercase citation that strict scanning rejects', () => {
    expect(parseCitations('see psalm 46:10 there')).toEqual([])
    expect(parseCitationsInTrustedText('see psalm 46:10 there').map(formatCitation)).toEqual([
      'Psalms 46:10',
    ])
  })

  it('finds a lowercase ordinal form', () => {
    expect(
      parseCitationsInTrustedText('first corinthians 13:4 says').map(formatCitation)
    ).toEqual(['1 Corinthians 13:4'])
  })

  // Loose scanning is only safe because 'is' and 'am' are no longer book
  // aliases -- the regex does match "is 3:5", and resolveBook is what rejects it.
  it('still invents nothing from ordinary prose', () => {
    expect(parseCitationsInTrustedText('The ratio is 3:5 in favor.')).toEqual([])
    expect(parseCitationsInTrustedText('for 5:25 minutes')).toEqual([])
  })
})

describe('verifiableQuotes', () => {
  it('drops a span too short to support a verdict', () => {
    expect(verifiableQuotes('It says "love" here.')).toEqual([])
  })

  it('keeps a span long enough to assert something', () => {
    expect(verifiableQuotes('It says "husbands love your wives" here.')).toEqual([
      'husbands love your wives',
    ])
  })
})

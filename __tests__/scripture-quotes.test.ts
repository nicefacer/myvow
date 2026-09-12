import {
  extractQuotes,
  sentenceRange,
  quoteMatchesVerse,
  MATCH_THRESHOLD,
  MIN_CONTIGUOUS_TOKENS,
} from '@/lib/scripture/quotes'

const EPH =
  'Husbands, love your wives, even as Christ also loved the assembly and gave himself up for her,'

describe('extractQuotes', () => {
  it('reads straight double quotes', () => {
    expect(extractQuotes('He said "love your wives" clearly.').map((q) => q.text)).toEqual([
      'love your wives',
    ])
  })

  // The corpus itself is typeset with curly quotes, and so is most model prose.
  it('reads curly double quotes', () => {
    expect(
      extractQuotes('He said \u201Clove your wives\u201D clearly.').map((q) => q.text)
    ).toEqual(['love your wives'])
  })

  // The bypass: a model writing inside a JSON string avoids escaping ", so it
  // reaches for single quotes instead.
  it('reads single quotes', () => {
    expect(extractQuotes("It says 'love your wives' here.").map((q) => q.text)).toEqual([
      'love your wives',
    ])
    expect(
      extractQuotes('It says \u2018love your wives\u2019 here.').map((q) => q.text)
    ).toEqual(['love your wives'])
  })

  // ...without turning every apostrophe into a quotation mark.
  it('does not treat apostrophes as quotes', () => {
    expect(extractQuotes("Christ's love for the church doesn't waver.")).toEqual([])
    expect(extractQuotes('He said it was John\u2019s idea and Mary\u2019s too.')).toEqual([])
  })

  it('reads several quotes in one string', () => {
    expect(extractQuotes('He said "one thing" and also "another thing".').map((q) => q.text)).toEqual([
      'one thing',
      'another thing',
    ])
  })

  it('reports offsets that slice back to the quote', () => {
    const text = 'Paul writes "Husbands, love your wives" plainly.'
    const [q] = extractQuotes(text)
    expect(text.slice(q.start, q.end)).toContain('Husbands, love your wives')
  })
})

describe('sentenceRange', () => {
  const text = 'First sentence here. Second one mentions Ephesians 5:25 exactly. Third one.'

  it('bounds the sentence containing an index', () => {
    const i = text.indexOf('Ephesians')
    const { start, end } = sentenceRange(text, i)
    expect(text.slice(start, end).trim()).toBe('Second one mentions Ephesians 5:25 exactly.')
  })

  it('handles the first and last sentence', () => {
    expect(text.slice(...Object.values(sentenceRange(text, 0)) as [number, number]).trim()).toBe(
      'First sentence here.'
    )
    const last = text.lastIndexOf('Third')
    expect(text.slice(sentenceRange(text, last).start, sentenceRange(text, last).end).trim()).toBe(
      'Third one.'
    )
  })
})

describe('quoteMatchesVerse', () => {
  it('accepts an exact quote', () => {
    expect(quoteMatchesVerse(EPH, EPH)).toBe(true)
  })

  it('accepts a faithful excerpt', () => {
    expect(quoteMatchesVerse('Husbands, love your wives', EPH)).toBe(true)
  })

  it('ignores case and punctuation', () => {
    expect(quoteMatchesVerse('HUSBANDS LOVE YOUR WIVES!!!', EPH)).toBe(true)
  })

  // The four bypasses, each now rejected.
  it('rejects invented wording', () => {
    expect(quoteMatchesVerse('you must obey every strict financial command', EPH)).toBe(false)
  })

  it('rejects a reordering that changes who submits to whom', () => {
    expect(
      quoteMatchesVerse('Wives, submit to your husbands even as Christ loved the assembly', EPH)
    ).toBe(false)
  })

  it('rejects an inserted negation', () => {
    expect(quoteMatchesVerse('Husbands, do not love your wives', EPH)).toBe(false)
  })

  it('rejects a short quote that is not a contiguous run', () => {
    // "never leave him" is three tokens; scattered word hits must not pass it.
    expect(quoteMatchesVerse('never leave him', EPH)).toBe(false)
    expect(quoteMatchesVerse('love your wives', EPH)).toBe(true)
  })

  it('rejects an empty quote', () => {
    expect(quoteMatchesVerse('', EPH)).toBe(false)
  })

  // The threshold is deliberately above the NIV rendering: the user's rule is
  // that quoted Bible words match the WEB corpus.
  it('rejects the NIV rendering of the same verse', () => {
    expect(
      quoteMatchesVerse('love your wives, just as Christ loved the church', EPH)
    ).toBe(false)
  })

  it('exposes its thresholds', () => {
    expect(MATCH_THRESHOLD).toBe(0.9)
    expect(MIN_CONTIGUOUS_TOKENS).toBe(4)
  })
})

/**
 * Scripture inside sermon text is judged like scripture anywhere.
 *
 * Verse text is the World English Bible as seeded in the corpus
 * (scripture_verses, translation WEB), copied from byhigm. The corpus writes
 * its apostrophe as U+2019, built here from its codepoint because literal and
 * escaped non-ASCII are both transliterated when files are written in this
 * repository.
 */
import {
  scanSermonText,
  redactSermonText,
  stripCitedSentences,
  planChunkFindings,
  sermonCitations,
} from '@/lib/scripture/sermon-scan'
import { findRecitation } from '@/lib/scripture/quotes'

const RSQ = String.fromCharCode(0x2019)
const curly = (s: string) => s.replace(/'/g, RSQ)

const EPH_5_25 =
  'Husbands, love your wives, even as Christ also loved the assembly and gave himself up for her,'
const COR_13_4 = curly("Love is patient and is kind. Love doesn't envy. Love doesn't brag, is not proud,")
const COR_13_5 = curly(
  "doesn't behave itself inappropriately, doesn't seek its own way, is not provoked, takes no account of evil;"
)
const GEN_2_24 =
  'Therefore a man will leave his father and his mother, and will join with his wife, and they will be one flesh.'

const VERSES = new Map([
  ['Ephesians 5:25', EPH_5_25],
  ['1 Corinthians 13:4', COR_13_4],
  ['1 Corinthians 13:5', COR_13_5],
  ['Genesis 2:24', GEN_2_24],
])

describe('the fixtures are the corpus text', () => {
  it('carries the corpus apostrophe as one codepoint', () => {
    expect([...COR_13_4].filter((c) => c.codePointAt(0) === 0x2019)).toHaveLength(2)
    expect([...COR_13_4]).toHaveLength(80)
    expect([...COR_13_5]).toHaveLength(107)
  })
})

describe('a quotation in marks beside a citation', () => {
  it('flags and removes a misquoted verse, keeping the teaching around it', () => {
    const text =
      'Marriage is a daily choice. Ephesians 5:25 says "Husbands, rule your wives, even as Christ ruled the assembly." So choose her again today.'
    const findings = scanSermonText(text, VERSES)
    expect(findings).toHaveLength(1)
    expect(findings[0]).toMatchObject({ kind: 'WORDING_MISMATCH', citation: 'Ephesians 5:25' })
    expect(findings[0].excerpt).toContain('rule your wives')

    const shown = redactSermonText(text, findings)
    expect(shown).not.toContain('rule your wives')
    expect(shown).not.toContain('Ephesians 5:25')
    expect(shown).toBe('Marriage is a daily choice. So choose her again today.')
  })

  it('keeps a faithful quotation', () => {
    const text = 'Ephesians 5:25 says "Husbands, love your wives, even as Christ also loved the assembly." Amen.'
    expect(scanSermonText(text, VERSES)).toEqual([])
  })

  it('keeps a faithful quotation typed with straight apostrophes', () => {
    const text = `Paul writes in 1 Corinthians 13:4, "Love is patient and is kind. Love doesn't envy."`
    expect(scanSermonText(text, VERSES)).toEqual([])
  })

  it('flags a quotation that inserts a negation', () => {
    const text = `1 Corinthians 13:4 tells us "Love is not patient and is kind."`
    expect(scanSermonText(text, VERSES).map((f) => f.kind)).toEqual(['WORDING_MISMATCH'])
  })
})

describe("the pastor's own words", () => {
  it('are never judged when no citation shares their sentence', () => {
    const text =
      'Last week I said "love is a decision you make each morning." Hold on to that. Our text is Ephesians 5:25.'
    expect(scanSermonText(text, VERSES)).toEqual([])
  })

  it('are not judged when they talk about a verse rather than recite it', () => {
    const text =
      'Ephesians 5:25 tells husbands to love their wives the way Christ loves the church, and that costs something.'
    expect(scanSermonText(text, VERSES)).toEqual([])
  })

  it('without any citation survive fail-closed stripping', () => {
    const text = 'Forgiveness is not forgetting. It is a choice to release the debt.'
    expect(stripCitedSentences(text)).toBe(text)
  })
})

describe('an unmarked recitation, as speech-to-text writes it', () => {
  // The NIV rendering, recited without quotation marks: not the corpus text.
  it('flags another translation recited in the citation sentence', () => {
    const text =
      'In Ephesians 5:25 Paul says husbands love your wives just as Christ loved the church and gave himself up for her. That is the call.'
    const findings = scanSermonText(text, VERSES)
    expect(findings.map((f) => f.kind)).toEqual(['WORDING_MISMATCH'])
    expect(redactSermonText(text, findings)).toBe('That is the call.')
  })

  it('keeps a faithful unmarked recitation, and commentary after it', () => {
    const text =
      'Ephesians 5:25 says husbands, love your wives, even as Christ also loved the assembly, and that is a daily choice.'
    expect(scanSermonText(text, VERSES)).toEqual([])
  })

  it('flags a recitation in the sentence after the citation', () => {
    const text =
      'Turn with me to Ephesians 5:25. Husbands love your wives just as Christ loved the church and gave himself up for her. Let that sink in.'
    const findings = scanSermonText(text, VERSES)
    expect(findings).toHaveLength(1)
    expect(redactSermonText(text, findings)).toBe('Turn with me to Ephesians 5:25. Let that sink in.')
  })

  it('does not reach past the next citation', () => {
    const text =
      'Turn to Ephesians 5:25. Now Genesis 2:24. Husbands love your wives just as Christ loved the church and gave himself up for her.'
    // The recitation sits after Genesis 2:24, so Ephesians 5:25 no longer
    // governs it, and it does not recite Genesis 2:24.
    expect(scanSermonText(text, VERSES)).toEqual([])
  })

  it('catches a leading negation that reverses a faithful tail', () => {
    const text =
      'Ephesians 5:25 says do not love your wives even as Christ also loved the assembly and gave himself up for her.'
    expect(scanSermonText(text, VERSES).map((f) => f.kind)).toEqual(['WORDING_MISMATCH'])
  })

  it('catches deleted negations', () => {
    const text = curly('1 Corinthians 13:5 says love behaves itself, is provoked, takes account of evil.')
    const recited = findRecitation('love behaves itself, is provoked, takes account of evil.', COR_13_5)
    expect(recited).not.toBeNull()
    expect(scanSermonText(text, VERSES).map((f) => f.kind)).toEqual(['WORDING_MISMATCH'])
  })

  it('keeps a faithful recitation with the corpus apostrophe typed straight', () => {
    const text = "1 Corinthians 13:4 says love is patient and is kind; love doesn't envy."
    expect(scanSermonText(text, VERSES)).toEqual([])
  })
})

describe('references', () => {
  it('flags a verse that does not exist and removes its sentence', () => {
    const text = 'Ephesians 5:45 says to endure. Keep going.'
    const findings = scanSermonText(text, VERSES)
    expect(findings).toEqual([
      expect.objectContaining({ kind: 'NONEXISTENT_REFERENCE', citation: 'Ephesians 5:45' }),
    ])
    expect(redactSermonText(text, findings)).toBe('Keep going.')
  })

  it('flags citation-shaped text naming no book', () => {
    const findings = scanSermonText('As Genesys 1:1 says, begin again.', VERSES)
    expect(findings.map((f) => f.kind)).toEqual(['UNRESOLVED_CITATION'])
  })

  it('lists every citation to look up, once', () => {
    expect(sermonCitations(['Ephesians 5:25 and Genesis 2:24.', 'Ephesians 5:25 again.'])).toEqual([
      { book: 'Ephesians', chapter: 5, verse: 25 },
      { book: 'Genesis', chapter: 2, verse: 24 },
    ])
  })
})

describe('failing closed', () => {
  it('removes cited sentences and the recitation window after them', () => {
    const text =
      'Grace first. Turn to Ephesians 5:25. Husbands love your wives. He gave himself. Then we pray. Amen.'
    expect(stripCitedSentences(text)).toBe('Grace first. Then we pray. Amen.')
  })
})

describe('findings per chunk', () => {
  const transcript =
    'We begin with grace. Turn with me to Ephesians 5:25.   Husbands love your wives just as Christ loved the church and gave himself up for her. Let that sink in.'
  const normalised = transcript.replace(/\s+/g, ' ')
  const split = normalised.indexOf('Husbands')
  const chunks = [
    { ordinal: 0, content: normalised.slice(0, split).trim() },
    { ordinal: 1, content: normalised.slice(split).trim() },
  ]

  it('finds a recitation whose citation ended the previous chunk', () => {
    // Chunk 1 alone has no citation, so a chunk-by-chunk scan misses it.
    expect(scanSermonText(chunks[1].content, VERSES)).toEqual([])

    const plan = planChunkFindings(transcript, chunks, VERSES)
    expect(plan.get(0)).toEqual([])
    const found = plan.get(1)!
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ kind: 'WORDING_MISMATCH', citation: 'Ephesians 5:25', at: 0 })
    expect(redactSermonText(chunks[1].content, [{ ...found[0], start: found[0].at }])).toBe('Let that sink in.')
  })

  it('scans chunk by chunk when a chunk is not in the transcript', () => {
    const foreign = [{ ordinal: 0, content: 'Ephesians 5:45 says endure.' }]
    const plan = planChunkFindings(transcript, foreign, VERSES)
    expect(plan.get(0)!.map((f) => f.kind)).toEqual(['NONEXISTENT_REFERENCE'])
  })

  it('scans chunk by chunk when there is no transcript', () => {
    const plan = planChunkFindings(null, chunks, VERSES)
    expect(plan.get(1)).toEqual([])
  })
})

/**
 * @jest-environment node
 */
import { gunzipSync } from 'zlib'
import { readFileSync } from 'fs'
import path from 'path'
import { APOSTROPHE_CODEPOINTS, extractQuotes, quoteMatchesVerse } from '@/lib/scripture/quotes'
import { formatCitation, normaliseCitation, scanCitations } from '@/lib/scripture/citations'

/**
 * The TypeScript guardrail and rag_prototype's Python port reach the same verdicts.
 *
 * The port drifted once: after Task 13 hardened quotes.ts, the Python still
 * accepted "Love is not patient" as 1 Corinthians 13:4 and a 1 Corinthians
 * 13:5 missing one of its two "doesn't"s. Both now run this one case table --
 * this file through src/lib/scripture/, rag_prototype/tests/test_conformance.py
 * through the Python -- and both assert its expected verdicts, so a rule
 * changed on one side alone turns that side red.
 *
 * The fixture is plain ASCII, with non-ASCII written {U+XXXX} and built here
 * at runtime: literal characters and backslash-u escapes are both
 * transliterated when files are written in this repository.
 */

interface QuoteCase {
  id: string
  ref: string
  quote: string
  expected: boolean
  forms: string[]
  source: string
  why: string
}

interface Fixture {
  forms: Record<string, number>
  verses: Record<string, { corpus: string; text: string }>
  quoteCases: QuoteCase[]
  extractCases: Array<{ id: string; text: string; expected: string[]; why: string }>
  citationCases: Array<{
    id: string
    text: string
    expected: Array<{ raw: string; resolved: boolean; citations: string[] }>
  }>
  normaliseCases: Array<{ id: string; raw: string; expected: string | null }>
}

const FIXTURE_PATH = path.join(process.cwd(), '__tests__/fixtures/scripture-quote-conformance.json')
const RAW = readFileSync(FIXTURE_PATH, 'utf8')
const DOC = JSON.parse(RAW) as Fixture

const CORPUS_APOSTROPHE = 0x2019

/** {U+XXXX} placeholders to their characters. */
const expand = (text: string) =>
  text.replace(/\{U\+([0-9A-F]{4,6})\}/g, (_m, hex: string) => String.fromCodePoint(parseInt(hex, 16)))

const decodeVerse = (text: string) => expand(text.split("'").join(String.fromCharCode(CORPUS_APOSTROPHE)))
const decodeQuote = (text: string, form: string) =>
  expand(text.split("'").join(String.fromCharCode(DOC.forms[form])))

const VERSES = new Map(Object.entries(DOC.verses).map(([ref, v]) => [ref, decodeVerse(v.text)]))

describe('the shared case table', () => {
  it('is plain ASCII', () => {
    expect([...RAW].filter((c) => (c.codePointAt(0) as number) > 127)).toEqual([])
  })

  it('holds the committed corpus text for every verse', () => {
    const gz = path.join(process.cwd(), 'prisma/data/scripture/web-protestant.txt.gz')
    const byRef = new Map<string, string>()
    for (const line of gunzipSync(readFileSync(gz)).toString('utf8').split(String.fromCharCode(10))) {
      const parts = line.split(' ')
      if (parts.length >= 3) byRef.set(`${parts[0]} ${parts[1]}`, parts.slice(2).join(' ').trim())
    }
    for (const [ref, entry] of Object.entries(DOC.verses)) {
      expect([ref, VERSES.get(ref)]).toEqual([ref, byRef.get(entry.corpus)])
    }
  })

  it('decodes the curly form as really curly', () => {
    const cor = VERSES.get('1 Corinthians 13:5') as string
    expect([...cor].filter((c) => c.codePointAt(0) === CORPUS_APOSTROPHE)).toHaveLength(2)
    expect(cor.includes("'")).toBe(false)
    expect([...decodeQuote("don't", 'curly')].map((c) => c.codePointAt(0))).toEqual([0x64, 0x6f, 0x6e, 0x2019, 0x74])
  })

  it('runs every apostrophe form quotes.ts knows, and no other', () => {
    expect(Object.values(DOC.forms).sort((a, b) => a - b)).toEqual([...APOSTROPHE_CODEPOINTS].sort((a, b) => a - b))
  })
})

const QUOTE_RUNS: Array<[string, QuoteCase, string]> = DOC.quoteCases.flatMap((c) =>
  c.forms.map((form) => [`${c.id} [${form}]`, c, form] as [string, QuoteCase, string])
)

describe('quoteMatchesVerse gives the table verdict', () => {
  it.each(QUOTE_RUNS)('%s', (_label, c, form) => {
    const verse = VERSES.get(c.ref) as string
    expect([c.why, quoteMatchesVerse(decodeQuote(c.quote, form), verse)]).toEqual([c.why, c.expected])
  })
})

describe('extractQuotes gives the table quotations', () => {
  it.each(DOC.extractCases.map((c) => [c.id, c] as const))('%s', (_id, c) => {
    expect(extractQuotes(expand(c.text)).map((q) => q.text)).toEqual(c.expected.map(expand))
  })
})

describe('scanCitations gives the table citations', () => {
  it.each(DOC.citationCases.map((c) => [c.id, c] as const))('%s', (_id, c) => {
    const found = scanCitations(expand(c.text)).map((h) => ({
      raw: h.raw,
      resolved: h.resolved,
      citations: h.citations.map(formatCitation),
    }))
    expect(found).toEqual(c.expected.map((h) => ({ ...h, raw: expand(h.raw) })))
  })
})

describe('normaliseCitation gives the table citation', () => {
  it.each(DOC.normaliseCases.map((c) => [c.id, c] as const))('%s', (_id, c) => {
    const found = normaliseCitation(expand(c.raw))
    expect(found ? formatCitation(found) : null).toBe(c.expected)
  })
})

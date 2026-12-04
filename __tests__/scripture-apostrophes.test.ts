/**
 * @jest-environment node
 */
import { gunzipSync } from 'zlib'
import { readFileSync } from 'fs'
import path from 'path'
import { resolveBook } from '@/lib/scripture/books'
import {
  APOSTROPHES,
  APOSTROPHE_CODEPOINTS,
  extractQuotes,
  isNegator,
  normaliseApostrophes,
  quoteMatchesVerse,
} from '@/lib/scripture/quotes'
import { sanitiseResponse, verifyResponse } from '@/lib/scripture/verify'

/**
 * A straight apostrophe and a curly one are the same apostrophe.
 *
 * The tokenizer used to drop only the curly forms, so a straight "don't"
 * became the two tokens "don" and "t" -- neither a negation word. An inserted
 * straight-apostrophe "don't" then reversed Colossians 3:13 and was accepted,
 * while 1 Corinthians 13:5 typed faithfully on a phone keyboard was rejected.
 *
 * Every non-ASCII character here is built from its codepoint at runtime: in
 * this repository literal curly quotes and backslash-u escapes are both
 * silently transliterated when files are written, and a fixture flattened that
 * way tests the straight form twice while claiming to test both.
 */

const RSQ = String.fromCharCode(0x2019)
const LSQ = String.fromCharCode(0x2018)
const MODIFIER = String.fromCharCode(0x02bc)
const FULLWIDTH = String.fromCharCode(0xff07)

/** Every apostrophe written as the given character. */
const withApostrophe = (text: string, mark: string) => text.split("'").join(mark)

const STRAIGHT = (text: string) => text
const CURLY = (text: string) => withApostrophe(text, RSQ)
const FORMS: Array<[string, (text: string) => string]> = [
  ['straight', STRAIGHT],
  ['curly', CURLY],
]

// The WEB text of each verse, exactly as the corpus stores it (typographic
// apostrophes). Checked against the committed corpus file below.
const COL_3_13 =
  'bearing with one another, and forgiving each other, if any man has a complaint against any; even as Christ forgave you, so you also do.'
const COR_13_4 = CURLY("Love is patient and is kind. Love doesn't envy. Love doesn't brag, is not proud,")
const PRO_5_8 = CURLY("Remove your way far from her. Don't come near the door of her house,")
const COR_13_5 = CURLY(
  "doesn't behave itself inappropriately, doesn't seek its own way, is not provoked, takes no account of evil;"
)

describe('the fixtures are the corpus text', () => {
  const GZ = path.join(process.cwd(), 'prisma/data/scripture/web-protestant.txt.gz')
  const lines = gunzipSync(readFileSync(GZ)).toString('utf8').split(String.fromCharCode(10))
  const verse = (code: string, ref: string) => {
    const line = lines.find((l) => l.startsWith(`${code} ${ref} `))
    expect(resolveBook(code, 'PROTESTANT')).not.toBeNull()
    return (line as string).slice(code.length + ref.length + 2).trim()
  }

  it.each([
    ['COL', '3:13', COL_3_13],
    ['1CO', '13:4', COR_13_4],
    ['1CO', '13:5', COR_13_5],
    ['PRO', '5:8', PRO_5_8],
  ])('%s %s matches the committed WEB text', (code, ref, fixture) => {
    expect(verse(code, ref)).toBe(fixture)
  })

  it('stores the corpus apostrophe as U+2019, so the curly form is really curly', () => {
    expect([...COR_13_5].filter((c) => c.codePointAt(0) === 0x2019)).toHaveLength(2)
    expect([...CURLY("don't")].map((c) => c.codePointAt(0))).toEqual([0x64, 0x6f, 0x6e, 0x2019, 0x74])
  })
})

describe('the two reported cases, in both apostrophe forms', () => {
  // Reported: accepted at 26/28 with a straight apostrophe, above the 0.9 bar.
  it.each(FORMS)('rejects Colossians 3:13 with "don\'t" inserted (%s)', (_label, form) => {
    const reversed = form(
      "bearing with one another, and forgiving each other, if any man has a complaint against any; even as Christ forgave you, so you also don't do."
    )
    expect(quoteMatchesVerse(reversed, COL_3_13)).toBe(false)
  })

  // Reported: rejected when typed with straight apostrophes.
  it.each(FORMS)('accepts 1 Corinthians 13:5 quoted faithfully (%s)', (_label, form) => {
    const faithful = form(
      "doesn't behave itself inappropriately, doesn't seek its own way, is not provoked, takes no account of evil;"
    )
    expect(quoteMatchesVerse(faithful, COR_13_5)).toBe(true)
  })

  it('treats U+2018, U+02BC and U+FF07 as the same apostrophe', () => {
    const base =
      "doesn't behave itself inappropriately, doesn't seek its own way, is not provoked, takes no account of evil"
    for (const mark of [LSQ, MODIFIER, FULLWIDTH]) {
      expect(quoteMatchesVerse(withApostrophe(base, mark), COR_13_5)).toBe(true)
    }
    const reversed =
      "bearing with one another, and forgiving each other, if any man has a complaint against any; even as Christ forgave you, so you also don't do."
    for (const mark of [LSQ, MODIFIER, FULLWIDTH]) {
      expect(quoteMatchesVerse(withApostrophe(reversed, mark), COL_3_13)).toBe(false)
    }
  })
})

describe('negated contractions, inserted and deleted', () => {
  it.each(FORMS)('rejects an inserted "won\'t" (%s)', (_label, form) => {
    const reversed = form(
      "bearing with one another, and forgiving each other, if any man has a complaint against any; even as Christ forgave you, so you also won't do."
    )
    expect(quoteMatchesVerse(reversed, COL_3_13)).toBe(false)
  })

  it.each(FORMS)('rejects an inserted "can\'t" (%s)', (_label, form) => {
    const reversed = form(
      "bearing with one another, and forgiving each other, if any man has a complaint against any; even as Christ forgave you, so you also can't do."
    )
    expect(quoteMatchesVerse(reversed, COL_3_13)).toBe(false)
  })

  // The verse says "doesn't" twice. Checking only whether the word appears
  // somewhere in the quote let one of the two go missing.
  it.each(FORMS)('rejects a deleted "doesn\'t" when another one remains (%s)', (_label, form) => {
    const reversed = form(
      "doesn't behave itself inappropriately, seek its own way, is not provoked, takes no account of evil;"
    )
    expect(quoteMatchesVerse(reversed, COR_13_5)).toBe(false)
  })

  it.each(FORMS)('rejects every negated contraction deleted (%s)', (_label, form) => {
    const reversed = form('behave itself inappropriately, seek its own way, is not provoked, takes no account of evil;')
    expect(quoteMatchesVerse(reversed, COR_13_5)).toBe(false)
  })

  // The verse already has a "not", so "is the word in the verse" is no guard
  // against a second one.
  it.each(FORMS)('rejects an inserted "not" in a verse that already negates (%s)', (_label, form) => {
    const reversed = form("Love is not patient and is kind. Love doesn't envy. Love doesn't brag, is not proud,")
    expect(quoteMatchesVerse(reversed, COR_13_4)).toBe(false)
  })

  it.each(FORMS)('accepts a faithful contraction-bearing quote (%s)', (_label, form) => {
    expect(
      quoteMatchesVerse(form("Love is patient and is kind. Love doesn't envy. Love doesn't brag, is not proud,"), COR_13_4)
    ).toBe(true)
    expect(quoteMatchesVerse(form("Love doesn't envy. Love doesn't brag"), COR_13_4)).toBe(true)
  })

  it.each(FORMS)('recognises the other negators the tokenizer must know (%s)', (_label, form) => {
    for (const negator of ["isn't", "doesn't", 'never', 'not', 'no', 'nor', 'neither', 'nothing']) {
      const reversed = form(
        `bearing with one another, and forgiving each other, if any man has a complaint against any; even as Christ forgave you, so you also ${negator} do.`
      )
      expect([negator, quoteMatchesVerse(reversed, COL_3_13)]).toEqual([negator, false])
    }
  })
})

describe('a verbatim excerpt is never blamed for a later negation', () => {
  // "her" appears twice, so the alignment can place the quote's last word on
  // the second one and appear to span the "Don't" between them. Judged by
  // position, that rejected a word-for-word quote; 2,858 verbatim clause runs
  // of the WEB were rejected this way before the verbatim-run rule.
  it.each(FORMS)('accepts the first sentence of Proverbs 5:8 (%s)', (_label, form) => {
    expect(quoteMatchesVerse(form('Remove your way far from her.'), PRO_5_8)).toBe(true)
  })

  it.each(FORMS)('still rejects that sentence with the negation carried into it (%s)', (_label, form) => {
    expect(quoteMatchesVerse(form("Don't remove your way far from her."), PRO_5_8)).toBe(false)
  })
})

describe('single-quoted quotations containing an apostrophe', () => {
  // The body of a single-quoted quote could not contain an apostrophe, so
  // 'Love doesn't envy' was never extracted -- and an unextracted quote is an
  // unchecked quote.
  it.each(FORMS)('extracts the whole quotation (%s)', (_label, form) => {
    const open = form === CURLY ? LSQ : "'"
    const close = form === CURLY ? RSQ : "'"
    const text = `Paul wrote ${open}${form("Love doesn't envy")}${close} in 1 Corinthians 13:4.`
    expect(extractQuotes(text).map((q) => q.text)).toEqual([form("Love doesn't envy")])
  })

  it.each(FORMS)('checks an altered single-quoted quotation against its verse (%s)', (_label, form) => {
    const open = form === CURLY ? LSQ : "'"
    const close = form === CURLY ? RSQ : "'"
    const verses = new Map([['1 Corinthians 13:4', COR_13_4]])
    const allowlist = ['1 Corinthians 13:4']
    const faithful = `1 Corinthians 13:4 says ${open}${form("Love doesn't envy. Love doesn't brag")}${close}.`
    const altered = `1 Corinthians 13:4 says ${open}${form("Love doesn't envy. Love does brag")}${close}.`
    expect(verifyResponse({ response: { scripture_explanation: faithful }, allowlist, verses }).ok).toBe(true)
    const verdict = verifyResponse({ response: { scripture_explanation: altered }, allowlist, verses })
    expect(verdict.ok).toBe(false)
    expect(verdict.violations[0].kind).toBe('wording_mismatch')
  })

  it('still does not read possessives and contractions as quotation marks', () => {
    expect(extractQuotes("Christ's love doesn't waver, and it isn't Paul's idea.")).toEqual([])
    expect(extractQuotes(CURLY("Christ's love doesn't waver, and it isn't Paul's idea."))).toEqual([])
  })

  it('still reads two single-quoted quotations as two', () => {
    expect(extractQuotes("He said 'one thing' and also 'another thing'.").map((q) => q.text)).toEqual([
      'one thing',
      'another thing',
    ])
  })
})

describe('recognising the sermon ignores apostrophe form', () => {
  // A quotation beside a citation is judged whether or not the sermon carries
  // it; what apostrophe form must not change is whether the mismatch is
  // recognised as the church's wording. A transcript typed with one form and
  // a model quoting it with the other is still the same words.
  it.each([
    ['straight sermon, curly quote', STRAIGHT, CURLY],
    ['curly sermon, straight quote', CURLY, STRAIGHT],
  ])('%s', (_label, sermonForm, quoteForm) => {
    const verses = new Map([['1 Corinthians 13:4', COR_13_4]])
    const response = {
      scripture_explanation: `Read 1 Corinthians 13:4, and as your pastor said, "${quoteForm(
        "love doesn't keep a ledger of yesterday's wrongs"
      )}".`,
    }
    const sermonText = sermonForm("Remember that love doesn't keep a ledger of yesterday's wrongs.")
    const verdict = verifyResponse({ response, allowlist: ['1 Corinthians 13:4'], verses, sermonText })
    expect(verdict.ok).toBe(false)
    expect(verdict.violations[0]).toMatchObject({ kind: 'wording_mismatch', echoesSermon: true })
  })
})

describe('the apostrophe set is really built from its codepoints', () => {
  // The whole point of building these at runtime: a write that flattened them
  // to U+0027 would collapse the set and still look right in an editor.
  const REQUIRED = [0x0027, 0x2018, 0x2019, 0x02bc, 0xff07]

  it('holds each required codepoint as a distinct one-character string', () => {
    const held = [...APOSTROPHES].map((c) => {
      expect([...c]).toHaveLength(1)
      return c.codePointAt(0)
    })
    for (const code of REQUIRED) expect(held).toContain(code)
    expect(APOSTROPHES.size).toBe(APOSTROPHE_CODEPOINTS.length)
    expect(new Set(held).size).toBe(APOSTROPHE_CODEPOINTS.length)
  })

  it('normalises every member to U+0027', () => {
    const all = [...APOSTROPHES].join('')
    expect([...normaliseApostrophes(all)].map((c) => c.codePointAt(0))).toEqual(
      APOSTROPHE_CODEPOINTS.map(() => 0x27)
    )
  })
})

describe('the negator list', () => {
  it.each([
    'not', 'no', 'never', 'nor', 'neither', 'nothing', 'nobody', 'nowhere', 'none', 'cannot',
    'dont', 'doesnt', 'didnt', 'isnt', 'arent', 'wasnt', 'werent', 'wont', 'cant', 'couldnt',
    'shouldnt', 'wouldnt', 'hasnt', 'havent', 'hadnt', 'aint', 'mustnt', 'neednt', 'shant',
  ])('knows %s', (token) => {
    expect(isNegator(token)).toBe(true)
  })

  it('does not count the halves of a split contraction', () => {
    for (const token of ['don', 'doesn', 'won', 'can', 'isn', 't']) expect(isNegator(token)).toBe(false)
  })
})

describe('sanitising takes every accepted closing mark with the sentence', () => {
  it.each([
    ['right single', RSQ],
    ['fullwidth single', FULLWIDTH],
    ['fullwidth double', String.fromCharCode(0xff02)],
  ])('%s', (_label, close) => {
    const response = { biblical_principle: `He said ${close === RSQ ? LSQ : close}Genesys 1:1 is the start.${close} Keep going.` }
    const { violations } = verifyResponse({ response, allowlist: [], verses: new Map() })
    expect(violations).toHaveLength(1)
    const cleaned = sanitiseResponse(response, violations, []) as Record<string, string>
    expect(cleaned.biblical_principle).toBe('Keep going.')
  })
})

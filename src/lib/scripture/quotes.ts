/**
 * Judging quoted words against the verse they claim to come from.
 *
 * Replaces a token-overlap score that let four separate rewrites through. It
 * accepted "Wives, submit to your husbands even as Christ loved the assembly"
 * as Ephesians 5:25 at 0.818, because it counted words without caring what
 * order they came in -- and for this audience, that particular rewrite is the
 * exact harm the guardrail exists to prevent.
 *
 * Rules, all of which must hold:
 *   1. order-aware overlap (longest common subsequence) of at least 0.9;
 *   2. every negation in the quote lines up with one in the verse;
 *   3. every negation in the stretch of verse the quote covers lines up with
 *      one in the quote;
 *   4. a quote too short to have much order must appear as a contiguous run.
 *
 * Apostrophes of every form are one character to all of these rules.
 *
 * Pure: no database, no network, no clock.
 */

export interface QuoteHit {
  text: string
  /** Offsets of the quotation including its marks, so a caller can cut by index. */
  start: number
  end: number
}

/**
 * How much of a quote must line up, in order, with the verse.
 *
 * 0.9 rather than 0.8 deliberately. At 0.8 the NIV rendering "love your wives,
 * just as Christ loved the church" passes as the WEB text of Ephesians 5:25,
 * and the rule here is that quoted Bible words match the corpus we ship.
 */
export const MATCH_THRESHOLD = 0.9

/**
 * Below this many tokens a quote carries too little order to score, so it must
 * instead appear verbatim and contiguous in the verse. Without this,
 * "never leave him" passes against any verse containing those words apart.
 */
export const MIN_CONTIGUOUS_TOKENS = 4

/**
 * Codepoints people and models use as an apostrophe.
 *
 * All of them must tokenise identically. The tokenizer once dropped only the
 * curly forms, so a straight "don't" split into "don" + "t" -- neither a
 * negation word -- and an inserted straight-apostrophe "don't" reversed a
 * verse and still passed. Phone keyboards type U+0027 or U+2019 depending on
 * a setting; models emit either; some keyboards produce the grave accent,
 * acute accent or modifier letter instead; CJK input produces the fullwidth
 * form.
 *
 * Built from codepoints at runtime because literal curly quotes and
 * backslash-u escapes are both silently transliterated when files are written
 * in this repository -- which is how the original asymmetry arose. A test
 * asserts the set holds each of these codepoints.
 */
export const APOSTROPHE_CODEPOINTS: readonly number[] = [
  0x0027, // apostrophe (straight)
  0x0060, // grave accent, typed as an apostrophe on some layouts
  0x00b4, // acute accent, likewise
  0x02bc, // modifier letter apostrophe
  0x2018, // left single quotation mark
  0x2019, // right single quotation mark (the corpus apostrophe)
  0x201b, // single high-reversed-9 quotation mark
  0x2032, // prime, substituted by some autocorrect
  0xff07, // fullwidth apostrophe
]

export const APOSTROPHES: ReadonlySet<string> = new Set(
  APOSTROPHE_CODEPOINTS.map((code) => String.fromCharCode(code))
)

/** Every apostrophe-like character written as U+0027, for verbatim comparisons. */
export function normaliseApostrophes(text: string): string {
  let out = ''
  for (const c of text) out += APOSTROPHES.has(c) ? "'" : c
  return out
}

const ch = (code: number) => String.fromCharCode(code)
const LDQ = ch(0x201c)
const RDQ = ch(0x201d)
const FW_DQ = ch(0xff02)
const LSQ = ch(0x2018)
const RSQ = ch(0x2019)
const FW_SQ = ch(0xff07)
const LAQ = ch(0x00ab)
const RAQ = ch(0x00bb)

/** Where a guarded quotation may open, and what may follow its close. */
const OPEN_GUARD = String.raw`(^|[\s(\[])`
const CLOSE_GUARD = String.raw`(?=$|[\s).,;:!?\]])`
/** A mark sitting between two letters or digits is an apostrophe, not a quote mark. */
const INTERNAL = (marks: string) => String.raw`(?<=[\p{L}\p{N}])[${marks}](?=[\p{L}\p{N}])`

/**
 * Double quotes: straight, both curly forms, and fullwidth.
 *
 * Apostrophes of any form are ordinary body characters here.
 */
const DOUBLE_RE = new RegExp(
  `["${LDQ}${FW_DQ}]([^"${LDQ}${RDQ}${FW_DQ}]+)["${RDQ}${FW_DQ}]`,
  'gu'
)

/**
 * Single quotes, guarded so apostrophes stay apostrophes.
 *
 * The opening mark must follow a space, a bracket or the start of the string,
 * and the closing mark must be followed by a space, punctuation or the end.
 * That keeps "Christ's love" out of the quote list while still catching a
 * model that avoided escaping its double quotes.
 *
 * The body may contain the same marks when they sit inside a word. Without
 * that, 'Love doesn't envy' -- in either apostrophe form -- was never
 * extracted at all, and an unextracted quote is an unchecked quote. A
 * trailing plural possessive ('the saints' love') still ends the quotation
 * early; that fails closed, because the shorter span is still judged.
 */
const SINGLE_MARKS = `'${LSQ}${RSQ}${FW_SQ}`
const SINGLE_RE = new RegExp(
  `${OPEN_GUARD}['${LSQ}${FW_SQ}]((?:[^${SINGLE_MARKS}]|${INTERNAL(SINGLE_MARKS)})+)['${RSQ}${FW_SQ}]${CLOSE_GUARD}`,
  'gu'
)

/**
 * Backtick pairs, guarded the same way SINGLE_RE is.
 *
 * A backtick has no apostrophe reading to protect against at the edges, but a
 * model that fenced a fabricated verse in backticks beside a citation still
 * needs its wording checked -- an unrecognised quote mark is an unchecked
 * quote. Some keyboards type the backtick as an apostrophe, so one inside a
 * word does not end the quotation.
 */
const BACKTICK_RE = new RegExp(
  `${OPEN_GUARD}\`((?:[^\`]|${INTERNAL('\`')})+)\`${CLOSE_GUARD}`,
  'gu'
)

/** Guillemets, built from their codepoints (U+00AB left, U+00BB right). */
const GUILLEMET_RE = new RegExp(`${OPEN_GUARD}${LAQ}([^${LAQ}${RAQ}]+)${RAQ}${CLOSE_GUARD}`, 'gu')

export function extractQuotes(text: string): QuoteHit[] {
  if (!text) return []
  const hits: QuoteHit[] = []

  for (const m of text.matchAll(DOUBLE_RE)) {
    const body = m[1].trim()
    if (body) hits.push({ text: body, start: m.index as number, end: (m.index as number) + m[0].length })
  }

  for (const re of [SINGLE_RE, BACKTICK_RE, GUILLEMET_RE]) {
    for (const m of text.matchAll(re)) {
      const body = m[2].trim()
      if (!body) continue
      const start = (m.index as number) + m[1].length
      hits.push({ text: body, start, end: (m.index as number) + m[0].length })
    }
  }

  return hits.sort((a, b) => a.start - b.start)
}

/** The sentence containing `index`, as offsets into `text`. */
export function sentenceRange(text: string, index: number): { start: number; end: number } {
  let start = 0
  for (let i = Math.min(index, text.length - 1); i > 0; i--) {
    const c = text[i]
    if ((c === '.' || c === '!' || c === '?' || c === '\n') && i < index) {
      start = i + 1
      break
    }
  }
  let end = text.length
  for (let i = index; i < text.length; i++) {
    const c = text[i]
    if (c === '.' || c === '!' || c === '?' || c === '\n') {
      end = i + 1
      break
    }
  }
  return { start, end }
}

/**
 * Lowercased word tokens.
 *
 * Every apostrophe form is dropped, so "don't" is the single token "dont"
 * however it was typed. Everything else that is not a letter or digit --
 * double quotes of every form included -- becomes a word break.
 */
function tokens(text: string): string[] {
  return tokenSpans(text).map((t) => t.token)
}

interface TokenSpan {
  token: string
  /** Offsets into the original text, so a caller can quote what was written. */
  start: number
  end: number
}

/**
 * tokens(), with where each token sits in the original text.
 *
 * One tokenizer for both, so a recitation found in a sermon is judged on
 * exactly the tokens quoteMatchesVerse would produce from it. Each character
 * is lowercased on its own because lowercasing the whole string can change
 * its length and so every offset after it.
 */
function tokenSpans(text: string): TokenSpan[] {
  const out: TokenSpan[] = []
  let current = ''
  let start = -1
  let end = -1
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (APOSTROPHES.has(c)) continue
    const lower = c.toLowerCase()
    if (/^[a-z0-9]+$/.test(lower)) {
      if (!current) start = i
      current += lower
      end = i + 1
    } else if (current) {
      out.push({ token: current, start, end })
      current = ''
    }
  }
  if (current) out.push({ token: current, start, end })
  return out
}

/**
 * Negation words, as tokens() spells them (apostrophes removed).
 *
 * A rewrite that inserts or drops a "not" says the opposite of the verse while
 * sharing almost all of its words, so overlap alone will never catch it.
 *
 * Every negated contraction in the WEB corpus is here (don't through hadn't).
 * The pronoun negators (nothing, nobody, nowhere) and the remaining negated
 * contractions (ain't, mustn't, needn't, shan't, mightn't, oughtn't) are here
 * because inserting any of them reverses a verse just as "not" does -- "so you
 * also nothing do" was accepted against Colossians 3:13 at 26/27.
 */
const NEGATORS = new Set([
  'not', 'no', 'never', 'nor', 'neither', 'cannot', 'none', 'without',
  'nothing', 'nobody', 'nowhere',
  'dont', 'doesnt', 'didnt', 'isnt', 'arent', 'wasnt', 'werent',
  'wont', 'cant', 'couldnt', 'shouldnt', 'wouldnt', 'hasnt', 'havent', 'hadnt',
  'aint', 'mustnt', 'neednt', 'shant', 'mightnt', 'oughtnt',
])

/** True when the token reverses meaning. Exported so the list can be tested. */
export function isNegator(token: string): boolean {
  return NEGATORS.has(token)
}

/**
 * Longest common subsequence, returned as matched (quote, verse) index pairs.
 *
 * The pairs matter as much as the count: they say which stretch of the verse
 * the quote actually covers, which is what lets a negation check apply to that
 * stretch alone rather than to the whole verse.
 */
function lcsPairs(a: string[], b: string[]): Array<[number, number]> {
  const n = a.length
  const m = b.length
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1])
    }
  }
  const pairs: Array<[number, number]> = []
  let i = n
  let j = m
  while (i > 0 && j > 0) {
    if (a[i - 1] === b[j - 1]) {
      pairs.push([i - 1, j - 1])
      i--
      j--
    } else if (dp[i - 1][j] >= dp[i][j - 1]) {
      i--
    } else {
      j--
    }
  }
  return pairs.reverse()
}

/** True when `needle` appears as a contiguous run inside `haystack`. */
function containsRun(haystack: string[], needle: string[]): boolean {
  if (needle.length === 0 || needle.length > haystack.length) return false
  outer: for (let i = 0; i <= haystack.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) {
      if (haystack[i + j] !== needle[j]) continue outer
    }
    return true
  }
  return false
}

export function quoteMatchesVerse(quote: string, verse: string): boolean {
  const q = tokens(quote)
  const v = tokens(verse)
  if (q.length === 0 || v.length === 0) return false

  // An inserted negation flips the meaning while sharing almost every word.
  for (const token of q) {
    if (NEGATORS.has(token) && !v.includes(token)) return false
  }

  if (q.length < MIN_CONTIGUOUS_TOKENS) return containsRun(v, q)

  // A verbatim run of the verse is faithful by construction: nothing inside
  // it was added or removed. Deciding it here also spares it the alignment
  // below, which can spread a faithful quote across a repeated word and so
  // take in a negation the quote never spanned.
  if (containsRun(v, q)) return true

  const pairs = lcsPairs(q, v)
  if (pairs.length / q.length < MATCH_THRESHOLD) return false

  const matchedQuote = new Set(pairs.map(([i]) => i))
  const matchedVerse = new Set(pairs.map(([, j]) => j))

  // The check above asks only whether the verse contains the word somewhere,
  // which is no guard in a verse that already negates: a second "not" put
  // into 1 Corinthians 13:4 ("Love is not patient ...") passed, because the
  // verse has "is not proud". A negation in the quote that the alignment
  // could not place is an inserted one.
  for (let i = 0; i < q.length; i++) {
    if (NEGATORS.has(q[i]) && !matchedQuote.has(i)) return false
  }

  // A DELETED negation flips it just as surely, and leaves a perfect score:
  // the quote is still a subsequence of the verse, just missing the word that
  // reverses it. "is not provoked, takes no account of evil" quoted as "is
  // provoked, takes account of evil" scored 1.0 and passed.
  //
  // Judged by position, not by word: 1 Corinthians 13:5 says "doesn't" twice,
  // and asking only whether the quote contains "doesn't" anywhere let one of
  // the two go missing.
  //
  // Only the stretch of verse the quote actually spans is checked, so a
  // faithful partial quote is never blamed for a negation in a clause it did
  // not claim to quote.
  const firstVerseIndex = pairs[0][1]
  const lastVerseIndex = pairs[pairs.length - 1][1]
  for (let k = firstVerseIndex; k <= lastVerseIndex; k++) {
    if (NEGATORS.has(v[k]) && !matchedVerse.has(k)) return false
  }

  return true
}

/**
 * Unmatched words allowed between two recited words before the recitation is
 * treated as having ended. Two absorbs a substituted phrase ("just as" for
 * "even as") without letting stray common words far apart stitch commentary
 * into something that looks recited.
 */
export const RECITATION_MAX_GAP = 2

/**
 * Share of a candidate stretch that must line up with the verse for it to
 * count as recited rather than talked about. Commentary that echoes a few of
 * a verse's words ("tells husbands to love their wives the way Christ loves
 * the church") sits near a half; a recitation in another translation or with
 * a word slipped sits well above three quarters.
 */
export const RECITATION_MIN_DENSITY = 0.75

export interface Recitation {
  /** The recited stretch exactly as written, for judging and for reporting. */
  text: string
  start: number
  end: number
}

/**
 * The stretch of `text` that recites `verse` without quotation marks, if any.
 *
 * Sermon transcripts rarely mark a quotation: speech-to-text writes "Paul
 * says husbands love your wives like Christ loved the church" with no marks
 * at all, so extractQuotes never sees it and a misquote would pass as the
 * pastor's commentary. This finds the densest run of words that line up, in
 * order, with the verse, and returns it only when it is long and dense enough
 * to be a recitation. Deciding whether the recitation is faithful stays with
 * quoteMatchesVerse.
 *
 * A negation within RECITATION_MAX_GAP words of either end is pulled into the
 * stretch. Without that, "do not love your wives as Christ loved the
 * assembly" is judged on its faithful tail alone and passes, reversed.
 */
export function findRecitation(text: string, verse: string): Recitation | null {
  const spans = tokenSpans(text)
  const q = spans.map((s) => s.token)
  const v = tokens(verse)
  if (q.length === 0 || v.length === 0) return null

  const pairs = lcsPairs(q, v)
  if (pairs.length < MIN_CONTIGUOUS_TOKENS) return null

  // Split the alignment wherever the text runs on too long without matching,
  // and keep the cluster with the most matched words.
  let best: Array<[number, number]> = []
  let current: Array<[number, number]> = [pairs[0]]
  for (let k = 1; k < pairs.length; k++) {
    if (pairs[k][0] - pairs[k - 1][0] - 1 > RECITATION_MAX_GAP) {
      if (current.length > best.length) best = current
      current = []
    }
    current.push(pairs[k])
  }
  if (current.length > best.length) best = current

  if (best.length < MIN_CONTIGUOUS_TOKENS) return null
  let lo = best[0][0]
  let hi = best[best.length - 1][0]
  // Density is decided before the negation pull below, so a reversing word
  // can never be what disqualifies a stretch from being judged at all.
  if (best.length / (hi - lo + 1) < RECITATION_MIN_DENSITY) return null

  for (let i = Math.max(0, lo - RECITATION_MAX_GAP); i < lo; i++) {
    if (NEGATORS.has(q[i])) {
      lo = i
      break
    }
  }
  for (let i = Math.min(q.length - 1, hi + RECITATION_MAX_GAP); i > hi; i--) {
    if (NEGATORS.has(q[i])) {
      hi = i
      break
    }
  }

  const start = spans[lo].start
  const end = spans[hi].end
  return { text: text.slice(start, end), start, end }
}

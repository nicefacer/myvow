/**
 * Judging quoted words against the verse they claim to come from.
 *
 * Replaces a token-overlap score that let four separate rewrites through. It
 * accepted "Wives, submit to your husbands even as Christ loved the assembly"
 * as Ephesians 5:25 at 0.818, because it counted words without caring what
 * order they came in -- and for this audience, that particular rewrite is the
 * exact harm the guardrail exists to prevent.
 *
 * Three rules, all of which must hold:
 *   1. order-aware overlap (longest common subsequence) of at least 0.9;
 *   2. every negation in the quote is also in the verse;
 *   3. a quote too short to have much order must appear as a contiguous run.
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

/** Double quotes: straight, and both curly forms. */
const DOUBLE_RE = /["\u201C]([^"\u201C\u201D]+)["\u201D]/g

/**
 * Single quotes, guarded so apostrophes stay apostrophes.
 *
 * The opening mark must follow a space, a bracket or the start of the string,
 * and the closing mark must be followed by a space, punctuation or the end.
 * That keeps "Christ's love" and "John\u2019s idea" out of the quote list while
 * still catching a model that avoided escaping its double quotes.
 */
const SINGLE_RE = /(^|[\s([])['\u2018]([^'\u2018\u2019]+)['\u2019](?=$|[\s).,;:!?\]])/g

export function extractQuotes(text: string): QuoteHit[] {
  if (!text) return []
  const hits: QuoteHit[] = []

  for (const m of text.matchAll(DOUBLE_RE)) {
    const body = m[1].trim()
    if (body) hits.push({ text: body, start: m.index as number, end: (m.index as number) + m[0].length })
  }

  for (const m of text.matchAll(SINGLE_RE)) {
    const body = m[2].trim()
    if (!body) continue
    const start = (m.index as number) + m[1].length
    hits.push({ text: body, start, end: (m.index as number) + m[0].length })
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

/** Lowercased word tokens: curly marks dropped, punctuation flattened. */
function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019\u201C\u201D]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
}

/**
 * Negation words, apostrophes already stripped by tokens().
 *
 * A rewrite that inserts or drops a "not" says the opposite of the verse while
 * sharing almost all of its words, so overlap alone will never catch it.
 */
const NEGATORS = new Set([
  'not', 'no', 'never', 'nor', 'neither', 'cannot', 'none', 'without',
  'dont', 'doesnt', 'didnt', 'isnt', 'arent', 'wasnt', 'werent',
  'wont', 'cant', 'couldnt', 'shouldnt', 'wouldnt', 'hasnt', 'havent', 'hadnt',
])

/** Length of the longest common subsequence: overlap that respects order. */
function lcsLength(a: string[], b: string[]): number {
  const rows = a.length + 1
  const cols = b.length + 1
  let prev = new Array<number>(cols).fill(0)
  let curr = new Array<number>(cols).fill(0)
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      curr[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], curr[j - 1])
    }
    const swap = prev
    prev = curr
    curr = swap
    curr.fill(0)
  }
  return prev[cols - 1]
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

  // A negation the verse does not contain flips its meaning. Checked first,
  // because no amount of overlap should excuse it.
  for (const token of q) {
    if (NEGATORS.has(token) && !v.includes(token)) return false
  }

  if (q.length < MIN_CONTIGUOUS_TOKENS) return containsRun(v, q)

  return lcsLength(q, v) / q.length >= MATCH_THRESHOLD
}

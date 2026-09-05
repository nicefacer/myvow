/**
 * Parsing and comparison of scripture citations.
 *
 * Pure: no database, no network, no clock. Everything here is a decision about
 * text, and every decision is reachable from a unit test.
 */
import { resolveBook } from '@/lib/scripture/books'

export interface Citation {
  book: string
  chapter: number
  verse: number
}

export function formatCitation(c: Citation): string {
  return `${c.book} ${c.chapter}:${c.verse}`
}

/**
 * A book name may be several words ("Song of Solomon"), may carry a leading
 * ordinal ("1 Corinthians", "First John"), and is followed by chapter:verse.
 * Anchored at both ends so a stray number cannot become a citation.
 */
const SINGLE_RE = /^\s*((?:[1-3]|first|second|third|i{1,3})?\s*[a-z][a-z\s.]*?)\s+(\d+):(\d+)\s*$/i

/**
 * The one grammar for a scripture citation, shared by every scanner here.
 *
 * The ordinal group ends in \s* rather than \s+ deliberately. normaliseCitation
 * accepts "1Co 13:4" with no space, and when this pattern required one, two
 * things happened: "1Co 13:4" scanned to nothing at all, so an off-allowlist
 * citation with fabricated wording passed verification with zero violations;
 * and "1Jn 4:8" scanned as "John 4:8", checking a citation against the wrong
 * book. Any spelling normaliseCitation accepts, this must find.
 *
 * "2B 3:4" now reaches resolveBook as a candidate and is rejected there. That
 * is the intended split: this pattern proposes, resolveBook decides.
 *
 * This finds CANDIDATES only -- it never decides. Whatever it captures is
 * handed to normaliseCitation, which is the single authority on whether a
 * string is a citation. Two regexes independently deciding the same grammar is
 * how the first version of this file silently dropped "First Corinthians 13:4"
 * and "II Timothy 3:16": the scanner's own book pattern rejected forms that
 * normaliseCitation accepted, so those citations vanished with no trace.
 *
 * The book name must start with a capital. Real citations in prose are
 * capitalised, and without this "the ratio is 3:5" scans as Isaiah 3:5 and
 * "for 5:25 minutes" scans as a citation to a book called "for".
 */
const CITATION_PATTERN = String.raw`((?:[1-3]|First|Second|Third|I{1,3})\s*)?([A-Z][a-zA-Z.]*(?:\s+of\s+[A-Z][a-z]+)?)\s+(\d+):(\d+)`

/** Untrusted prose -- model output. Book name must be capitalised. */
const SCAN_RE = new RegExp(CITATION_PATTERN, 'g')

/**
 * Trusted prose -- curated retrieval sources.
 *
 * Same pattern, case-insensitive. Built from the one CITATION_PATTERN string
 * rather than written out again: two regexes for one grammar is exactly how
 * this file previously lost "First Corinthians 13:4", and the fix is not to
 * write the second one more carefully but to stop having a second one.
 *
 * Looser is correct here because the input is different in kind. Allowlist
 * sources are admin-curated articles and indexed sermons -- never the model's
 * output and never the user's message. A false positive costs a permitted
 * citation nobody will make; a false negative silently forbids the model from
 * quoting scripture it was correctly given. This direction is also only safe
 * because 'is' and 'am' were removed as book aliases, so "the ratio is 3:5"
 * still resolves to nothing.
 */
const SCAN_RE_LOOSE = new RegExp(CITATION_PATTERN, 'gi')

export function normaliseCitation(raw: string): Citation | null {
  if (!raw) return null
  const m = SINGLE_RE.exec(raw)
  if (!m) return null
  const book = resolveBook(m[1])
  if (!book) return null
  const chapter = Number(m[2])
  const verse = Number(m[3])
  // Chapter and verse are 1-indexed everywhere in scripture. A zero is either
  // a parse error or a fabrication; either way it is not a citation.
  if (!Number.isInteger(chapter) || chapter < 1) return null
  if (!Number.isInteger(verse) || verse < 1) return null
  return { book, chapter, verse }
}

/** Citations in untrusted prose. Strict: the book name must be capitalised. */
export function parseCitations(text: string): Citation[] {
  return scan(text, SCAN_RE)
}

/**
 * Citations in curated retrieval text, matched case-insensitively.
 *
 * Used only to build the allowlist, never to judge a model response. See
 * SCAN_RE_LOOSE for why the two differ.
 */
export function parseCitationsInTrustedText(text: string): Citation[] {
  return scan(text, SCAN_RE_LOOSE)
}

function scan(text: string, pattern: RegExp): Citation[] {
  if (!text) return []
  const found: Citation[] = []
  const seen = new Set<string>()
  for (const m of text.matchAll(pattern)) {
    // m[1] is the optional ordinal prefix ("1 ", "First ", "II "), m[2] the
    // book, m[3]/m[4] chapter and verse. Reassembled verbatim so
    // normaliseCitation sees exactly what the text said.
    const citation = normaliseCitation(`${m[1] ?? ''}${m[2]} ${m[3]}:${m[4]}`)
    if (!citation) continue
    const k = formatCitation(citation)
    if (seen.has(k)) continue
    seen.add(k)
    found.push(citation)
  }
  return found
}

/**
 * Text inside double quotes, straight or curly.
 *
 * Curly quotes matter: the WEB corpus uses them throughout, and so does any
 * model trained on well-typeset English. A scanner that only understood the
 * straight forms would miss most real quotations.
 *
 * Written as \u escapes rather than literal characters, deliberately. The
 * first version of this file used literals and they were silently
 * transliterated to plain ASCII quotes, which disarmed the scanner completely
 * while every test still passed -- the "curly quotes" test had been
 * transliterated too, so it checked straight quotes twice.
 */
const QUOTE_RE = /["\u201C]([^"\u201C\u201D]+)["\u201D]/g

export function extractQuotedSpans(text: string): string[] {
  if (!text) return []
  return Array.from(text.matchAll(QUOTE_RE), (m) => m[1].trim()).filter(Boolean)
}

/** Lowercased word tokens, punctuation and curly quotes stripped. */
function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019\u201C\u201D]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
}

/**
 * The fraction of the quoted text's words that appear in the verse.
 *
 * Asymmetric on purpose. A short faithful excerpt of a long verse should score
 * high, so the denominator is the quote, not the verse. The question being
 * asked is "is everything this claims to quote actually in the verse", not
 * "did it quote the whole verse".
 *
 * Multiset semantics: a quote repeating a word twice needs it twice in the
 * verse, so padding a fabrication with a common word cannot lift the score.
 */
export function wordingOverlap(quoted: string, verse: string): number {
  const q = tokens(quoted)
  if (q.length === 0) return 0
  const pool = new Map<string, number>()
  for (const t of tokens(verse)) pool.set(t, (pool.get(t) ?? 0) + 1)

  let hits = 0
  for (const t of q) {
    const remaining = pool.get(t) ?? 0
    if (remaining > 0) {
      hits++
      pool.set(t, remaining - 1)
    }
  }
  return hits / q.length
}

/**
 * Shortest quoted span worth scoring.
 *
 * Because wordingOverlap divides by the quote's length, a one-word quote of a
 * word that really is in the verse scores a perfect 1.0. That is not evidence
 * of faithful quotation -- it is too little text to carry a claim either way,
 * and treating it as a pass makes the check look stronger than it is.
 *
 * Four tokens is the point where a span starts to assert something. Below it
 * we decline to judge rather than returning a verdict we cannot support.
 */
export const MIN_VERIFIABLE_QUOTE_TOKENS = 4

/**
 * Quoted spans long enough to be worth checking.
 *
 * Separate from extractQuotedSpans so extraction stays honest about what the
 * text contains and this function carries the policy. A caller that wants to
 * know "what did it quote" and one that wants to know "what can I verify" are
 * asking different questions.
 */
export function verifiableQuotes(text: string): string[] {
  return extractQuotedSpans(text).filter(
    (span) => tokens(span).length >= MIN_VERIFIABLE_QUOTE_TOKENS
  )
}

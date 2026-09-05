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

/** The same shape, unanchored, for scanning prose. */
const SCAN_RE = /((?:[1-3]|first|second|third)?\s*[A-Za-z][A-Za-z.]*(?:\s+of\s+[A-Za-z]+)?)\s+(\d+):(\d+)/g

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

export function parseCitations(text: string): Citation[] {
  if (!text) return []
  const found: Citation[] = []
  const seen = new Set<string>()
  for (const m of text.matchAll(SCAN_RE)) {
    const citation = normaliseCitation(`${m[1]} ${m[2]}:${m[3]}`)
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
 */
const QUOTE_RE = /[""]([^"""]+)[""]/g

export function extractQuotedSpans(text: string): string[] {
  if (!text) return []
  return Array.from(text.matchAll(QUOTE_RE), (m) => m[1].trim()).filter(Boolean)
}

/** Lowercased word tokens, punctuation and curly quotes stripped. */
function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[''""]/g, '')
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

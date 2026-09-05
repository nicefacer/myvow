/**
 * The verdict on one response's scripture.
 *
 * Two questions, both of which must pass:
 *
 *   1. Is every citation on the allowlist? Catches a reference invented
 *      wholesale.
 *   2. Does quoted wording match the corpus verse? Catches invented words
 *      attributed to a real reference.
 *
 * Question 2 applies to QUOTED SPANS ONLY. Unquoted paraphrase is deliberately
 * not wording-checked: judging whether a paraphrase is faithful needs a model,
 * and putting a model in charge of checking a model reintroduces exactly the
 * unreliability this exists to remove. Paraphrase is governed by question 1
 * alone, which bounds it to verses that were actually retrieved.
 */
import {
  formatCitation,
  parseCitations,
  verifiableQuotes,
  wordingOverlap,
} from '@/lib/scripture/citations'

/**
 * Fields a citation can appear in. scripture_references is the structured one
 * the UI renders; the rest are free text that may carry an inline citation.
 */
export const SCANNED_FIELDS = [
  'scripture_references',
  'scripture_explanation',
  'biblical_principle',
  'personalised_prayer',
  'practical_assignment',
] as const

/**
 * How much of a quoted span must appear in the verse. Set at 0.6 so ordinary
 * partial quotation and light modernisation pass, while an invented sentence
 * does not. Named rather than inline so the tests and the tuning conversation
 * point at one place.
 */
export const WORDING_THRESHOLD = 0.6

export interface Violation {
  kind: 'unlisted_citation' | 'wording_mismatch'
  citation: string
  field: string
}

export interface VerifyResult {
  ok: boolean
  violations: Violation[]
}

function fieldText(value: unknown): string {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.filter((v) => typeof v === 'string').join('\n')
  return ''
}

export function verifyResponse(input: {
  response: Record<string, unknown>
  allowlist: string[]
  verses: Map<string, string>
}): VerifyResult {
  const permitted = new Set(input.allowlist)
  const violations: Violation[] = []

  for (const field of SCANNED_FIELDS) {
    const text = fieldText(input.response[field])
    if (!text) continue

    // scripture_references holds bare citations; free text holds prose. Parse
    // handles both, since a bare citation is prose containing one citation.
    for (const citation of parseCitations(text)) {
      const key = formatCitation(citation)
      if (!permitted.has(key)) {
        violations.push({ kind: 'unlisted_citation', citation: key, field })
      }
    }

    // Wording, for quoted spans long enough to assert something. A one- or
    // two-word span scores 1.0 against any verse containing those words, which
    // is not evidence of anything -- verifiableQuotes drops them so we decline
    // to judge rather than returning a pass we cannot support.
    const quotes = verifiableQuotes(text)
    if (quotes.length === 0) continue

    for (const citation of parseCitations(text)) {
      const key = formatCitation(citation)
      const verse = input.verses.get(key)
      // No corpus row means the wording question cannot be asked. Degrade to
      // the allowlist check rather than inventing a verdict.
      if (!verse) continue
      const best = Math.max(...quotes.map((q) => wordingOverlap(q, verse)))
      if (best < WORDING_THRESHOLD) {
        violations.push({ kind: 'wording_mismatch', citation: key, field })
      }
    }
  }

  return { ok: violations.length === 0, violations }
}

/**
 * Strips scripture from a response that failed verification.
 *
 * The pastoral guidance is kept. Discarding the whole answer would punish a
 * distressed user for a model error, and the guidance is the part they came
 * for. What is removed is only the part we cannot vouch for.
 */
export function sanitiseResponse(
  response: Record<string, unknown>,
  violations: Violation[]
): Record<string, unknown> {
  if (violations.length === 0) return response

  const cleaned = { ...response }
  cleaned.scripture_references = []
  cleaned.scripture_explanation = ''

  // Free-text fields keep their pastoral content but lose the citation, which
  // would otherwise stand unsupported once the reference list is emptied.
  for (const field of ['biblical_principle', 'personalised_prayer', 'practical_assignment']) {
    const text = cleaned[field]
    if (typeof text !== 'string' || !text) continue
    let stripped = text
    for (const c of parseCitations(text)) {
      stripped = stripped.split(formatCitation(c)).join('').replace(/\s{2,}/g, ' ').trim()
    }
    cleaned[field] = stripped
  }

  return cleaned
}

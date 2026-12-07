/**
 * Citation generation.
 *
 * Citations are produced from the corpus row and the record, never from
 * the model's output. A citation assembled from what a model said would
 * attest only that the model was confident, which is the thing being
 * checked rather than evidence about it.
 *
 * The licence note is carried per verse rather than per module so a
 * licensed translation seeded alongside the public-domain one is attributed
 * correctly without anyone remembering to change a constant here.
 *
 * Pure: no database, no network, no clock.
 */
import type { PassageRecord } from '@/lib/sie/types'

export interface VerseRow {
  citation: string
  text: string
  translation: string
  licenseNote?: string | null
}

export interface CitationOptions {
  /** Include the verse text, not only the reference. Defaults to true. */
  includeText?: boolean
  /** Append the licence note. Defaults to false; display surfaces set it. */
  includeLicense?: boolean
}

/**
 * One citation line.
 *
 * Quotation marks are plain ASCII, matching the repository convention and
 * the verifier's own normalisation. The verse text is passed through
 * untouched otherwise: the whole guarantee of this system is that a quoted
 * verse matches the corpus exactly, so this function must never tidy,
 * re-wrap or re-punctuate it.
 */
export function formatVerseCitation(row: VerseRow, options: CitationOptions = {}): string {
  const includeText = options.includeText ?? true
  const head = `${row.citation} (${row.translation})`
  const body = includeText ? ` "${row.text}"` : ''
  const licence =
    options.includeLicense && row.licenseNote ? ` [${row.licenseNote}]` : ''
  return `${head}${body}${licence}`
}

/**
 * The attribution line for a knowledge record.
 *
 * Separate from the verse citation because they are two different claims:
 * one is that these are the words of the text, the other is that this is
 * who interpreted it. Running them together would let an interpretive
 * judgment borrow the authority of the verse.
 */
export function formatRecordAttribution(record: PassageRecord): string {
  const consulted =
    record.attribution.consulted.length > 0
      ? ` Consulted: ${record.attribution.consulted.join('; ')}.`
      : ''
  return `Interpretation and counselling notes for ${record.citation}: ${record.attribution.authoredBy}, reviewed ${record.attribution.reviewedAt}.${consulted}`
}

/** Citation lines for a set of verses, de-duplicated, in corpus order. */
export function buildCitations(rows: VerseRow[], options: CitationOptions = {}): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const row of rows) {
    const line = formatVerseCitation(row, options)
    if (seen.has(line)) continue
    seen.add(line)
    out.push(line)
  }
  return out
}

/**
 * The set of citations a single response is permitted to make.
 *
 * Built only from what retrieval actually injected into this turn's prompt.
 * Never from the model's own output, and never from the user's message --
 * either would let the thing being checked choose the check.
 *
 * Pure: no database, no network, no clock. The caller does the retrieval and
 * hands the results in.
 */
import {
  formatCitation,
  normaliseCitation,
  parseCitations,
} from '@/lib/scripture/citations'

export interface AllowlistSource {
  /** An explicit reference field, e.g. KnowledgeBaseArticle.reference. */
  reference?: string | null
  /** Prose that may contain citations, e.g. the article body or a sermon chunk. */
  body?: string | null
}

export function buildAllowlist(sources: AllowlistSource[]): string[] {
  const found = new Set<string>()

  for (const source of sources) {
    if (source.reference) {
      const direct = normaliseCitation(source.reference)
      // A reference field can hold either a bare citation or prose containing
      // one, so fall back to scanning rather than discarding it. Scanning is
      // case-insensitive now, so a lowercase curated reference is no longer
      // silently dropped.
      if (direct) found.add(formatCitation(direct))
      else for (const c of parseCitations(source.reference)) found.add(formatCitation(c))
    }
    if (source.body) {
      for (const c of parseCitations(source.body)) found.add(formatCitation(c))
    }
  }

  return Array.from(found).sort()
}

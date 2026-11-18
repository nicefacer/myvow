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
  PLATFORM_CANON,
} from '@/lib/scripture/citations'
import { type CanonId } from '@/lib/scripture/books'

export interface AllowlistSource {
  /** An explicit reference field, e.g. KnowledgeBaseArticle.reference. */
  reference?: string | null
  /** Prose that may contain citations, e.g. the article body or a sermon chunk. */
  body?: string | null
}

/**
 * The canon decides what counts as a citation at all, so it decides what can
 * reach the allowlist. A Catholic library's retrieved article citing Sirach 3
 * must put Sirach 3 on the list; a Protestant one's must not.
 */
export function buildAllowlist(
  sources: AllowlistSource[],
  canon: CanonId = PLATFORM_CANON
): string[] {
  const found = new Set<string>()

  for (const source of sources) {
    if (source.reference) {
      const direct = normaliseCitation(source.reference, canon)
      // A reference field can hold either a bare citation or prose containing
      // one, so fall back to scanning rather than discarding it. Scanning is
      // case-insensitive now, so a lowercase curated reference is no longer
      // silently dropped.
      if (direct) found.add(formatCitation(direct))
      else for (const c of parseCitations(source.reference, canon)) found.add(formatCitation(c))
    }
    if (source.body) {
      for (const c of parseCitations(source.body, canon)) found.add(formatCitation(c))
    }
  }

  return Array.from(found).sort()
}

/**
 * Verse lookup against the seeded corpus.
 *
 * The only module in src/lib/scripture that touches the database. Kept apart
 * from the pure ones so the parsing and comparison rules stay exhaustively
 * testable without a database.
 */
import { prisma } from '@/lib/prisma'
import { formatCitation, normaliseCitation, type Citation } from '@/lib/scripture/citations'

export const DEFAULT_TRANSLATION = 'WEB'

/**
 * Verse text for each citation, keyed by its canonical string.
 *
 * A citation with no row is simply absent from the map rather than throwing.
 * The caller decides what a missing verse means; here it is data, not an
 * error.
 */
export async function lookupVerses(
  citations: Citation[],
  translation: string = DEFAULT_TRANSLATION
): Promise<Map<string, string>> {
  if (citations.length === 0) return new Map()

  const rows = await prisma.scriptureVerse.findMany({
    where: {
      translation,
      OR: citations.map((c) => ({ book: c.book, chapter: c.chapter, verse: c.verse })),
    },
    select: { book: true, chapter: true, verse: true, text: true },
  })

  return new Map(rows.map((r) => [formatCitation(r), r.text]))
}

/**
 * The allowlist entries that actually exist in the corpus.
 *
 * Retrieval sources are curated, but curation is not proofreading: a typo or a
 * mis-remembered reference in a knowledge-base article would otherwise become
 * a verse the model is permitted to cite, and the guardrail would wave through
 * a citation to a verse that does not exist.
 *
 * Fails closed. If the corpus cannot be read we return nothing rather than
 * everything, so the model cites no scripture at all instead of citing
 * unchecked scripture.
 */
export async function filterToCorpus(
  allowlist: string[],
  translation: string = DEFAULT_TRANSLATION
): Promise<string[]> {
  if (allowlist.length === 0) return []

  const parsed = allowlist
    .map((entry) => ({ entry, citation: normaliseCitation(entry) }))
    .filter((x): x is { entry: string; citation: Citation } => x.citation !== null)
  if (parsed.length === 0) return []

  try {
    const rows = await prisma.scriptureVerse.findMany({
      where: {
        translation,
        OR: parsed.map(({ citation }) => ({
          book: citation.book,
          chapter: citation.chapter,
          verse: citation.verse,
        })),
      },
      select: { book: true, chapter: true, verse: true },
    })
    const present = new Set(rows.map((r) => formatCitation(r)))
    return parsed.filter(({ citation }) => present.has(formatCitation(citation))).map(({ entry }) => entry)
  } catch (err) {
    console.error('[scripture] corpus check unavailable; allowing no citations', err)
    return []
  }
}

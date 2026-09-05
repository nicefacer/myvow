/**
 * Verse lookup against the seeded corpus.
 *
 * The only module in src/lib/scripture that touches the database. Kept apart
 * from the pure ones so the parsing and comparison rules stay exhaustively
 * testable without a database.
 */
import { prisma } from '@/lib/prisma'
import { formatCitation, type Citation } from '@/lib/scripture/citations'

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

/**
 * Verse lookup against a seeded, approved corpus.
 *
 * The only module in src/lib/scripture that touches the database. Kept apart
 * from the pure ones so the parsing and comparison rules stay exhaustively
 * testable without a database.
 *
 * Every read here is gated on the edition being available
 * (scripture_translations.isAvailable, which the database only permits for an
 * APPROVED edition with a recorded corpus checksum). An edition that is not
 * available returns NOTHING -- it does not fall back to the platform's own
 * text. Answering a Catholic parish out of a Protestant canon would be a
 * doctrinal error delivered as a verified fact, which is worse than no answer,
 * and it would be invisible: the citations would all check out.
 *
 * So an unsourced canon is a visible gap. That is the property that lets the
 * registry ship before every corpus has arrived.
 */
import { prisma } from '@/lib/prisma'
import { formatCitation, normaliseCitation, type Citation } from '@/lib/scripture/citations'

/**
 * The edition used when no owner has chosen one.
 *
 * Named a fallback, not a default, because it is the platform's own text and
 * not "the" translation: surfaces with no owner -- the marketing pages, the
 * public blog -- read from it. Phase B Task 7 is what gives an owner its own
 * choice; until then every caller lands here.
 */
export const PLATFORM_FALLBACK_TRANSLATION = 'WEB'

/**
 * Whether this edition may be quoted at all.
 *
 * Fails closed on an unreadable registry, like filterToCorpus below: if we
 * cannot tell whether a text was approved, we have not established that it
 * was.
 */
export async function translationIsAvailable(translation: string): Promise<boolean> {
  if (!translation) return false
  try {
    const row = await prisma.scriptureTranslation.findUnique({
      where: { code: translation },
      select: { isAvailable: true },
    })
    return row?.isAvailable === true
  } catch (err) {
    console.error('[scripture] translation registry unavailable; quoting nothing', err)
    return false
  }
}

/**
 * Verse text for each citation, keyed by its canonical string.
 *
 * A citation with no row is simply absent from the map rather than throwing.
 * The caller decides what a missing verse means; here it is data, not an
 * error.
 */
export async function lookupVerses(
  citations: Citation[],
  translation: string = PLATFORM_FALLBACK_TRANSLATION
): Promise<Map<string, string>> {
  if (citations.length === 0) return new Map()
  // No approved edition, no verses. Never another edition's text.
  if (!(await translationIsAvailable(translation))) return new Map()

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
  translation: string = PLATFORM_FALLBACK_TRANSLATION
): Promise<string[]> {
  if (allowlist.length === 0) return []
  if (!(await translationIsAvailable(translation))) return []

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

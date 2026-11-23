/**
 * Retrieved passages, grouped by the source they came from.
 *
 * Retrieval returns passages; a member's question is usually about what their
 * library TEACHES, which is a question about sources. Two passages from one
 * sermon are one voice, and two passages from two preachers are two -- and a
 * prompt that lists five passages flat invites the model to average them into
 * a single position that none of them holds.
 *
 * Grouping is the cheap half. The expensive half is what the grouping makes
 * sayable: with sources named and separate, disagreement between them can be
 * reported AS disagreement, attributed, with each position's own citations,
 * instead of being resolved silently in favour of whichever passage ranked
 * first.
 *
 * And one thing this module exists to keep saying: comparison here ranges over
 * ONE library. That is the isolation promise working as designed, not a gap,
 * but it makes a specific misreading available to a member -- a congregation
 * that has uploaded one preacher will never see disagreement, and must not
 * conclude from that that there is none to see. `comparisonScope` is how that
 * limit travels with the comparison instead of being left to a UI to remember.
 */
import type { SermonHit } from '@/lib/sermons/search'

/**
 * How many sources one answer may compare.
 *
 * Bounded for the same reason MAX_SEARCH_LIMIT is: a prompt is a budget. Eight
 * is well above the default retrieval limit of six passages, so in practice
 * this only bites when a caller has asked for many hits and they came from
 * many documents.
 */
export const MAX_COMPARED_SOURCES = 8

export interface SourceGroup {
  documentId: string
  title: string
  author: string | null
  /**
   * What the model is allowed to call this source.
   *
   * Exists so the response schema can restrict attribution to an enum of the
   * sources actually retrieved -- the same move the allowlist makes for
   * citations. An invented preacher is then unrepresentable rather than
   * discouraged, which matters more here than almost anywhere else in the
   * product: putting a position in a named pastor's mouth is a
   * misrepresentation their congregation would be right to complain about, and
   * unlike a fabricated verse there is no corpus to check it against.
   */
  label: string
  passages: Array<{ ordinal: number; content: string }>
}

/** The label a source is known by, in the prompt and in the response. */
export function sourceLabel(hit: { sermonTitle: string; author: string | null }): string {
  return hit.author ? `"${hit.sermonTitle}" by ${hit.author}` : `"${hit.sermonTitle}"`
}

/**
 * Passages grouped by the document they came from, in the order the documents
 * first appear.
 *
 * Retrieval order is kept rather than sorted by title or author: the first
 * source is the one that answered the question best, and reordering would
 * quietly change which source the model treats as the main one.
 *
 * Passages within a source are ordered by their place in the document, not by
 * how well they matched. A member reading two passages from one sermon should
 * meet them in the order the preacher said them.
 */
export function groupBySource(hits: SermonHit[]): SourceGroup[] {
  const byDocument = new Map<string, SourceGroup>()
  for (const hit of hits) {
    const existing = byDocument.get(hit.sermonId)
    if (existing) {
      existing.passages.push({ ordinal: hit.ordinal, content: hit.content })
      continue
    }
    if (byDocument.size >= MAX_COMPARED_SOURCES) continue
    byDocument.set(hit.sermonId, {
      documentId: hit.sermonId,
      title: hit.sermonTitle,
      author: hit.author,
      label: sourceLabel(hit),
      passages: [{ ordinal: hit.ordinal, content: hit.content }],
    })
  }
  const groups = [...byDocument.values()]
  for (const group of groups) group.passages.sort((a, b) => a.ordinal - b.ordinal)
  return groups
}

export interface ComparisonScope {
  /** Documents compared. */
  sources: number
  /** Distinct named authors among them. An unattributed document counts as none. */
  authors: number
  /** One sentence naming what was compared and what was not. */
  statement: string
}

/**
 * What was compared, as a member should be told it.
 *
 * The second half of the statement is the part that matters and the part a UI
 * would be most tempted to drop. "These sources agree" and "there is no
 * disagreement about this" are different claims, and only the first is one
 * this product can make: it has searched one library. A congregation with one
 * preacher on file will always see agreement, and saying so without saying
 * what was searched would turn a storage fact into a doctrinal one.
 *
 * Phrased for any kind of library. "Your own library" is true of a
 * congregation, an institution and a person alike, so the sentence does not
 * need to know which it is addressing -- and cannot get it wrong.
 */
export function comparisonScope(groups: SourceGroup[]): ComparisonScope {
  const authors = new Set(groups.map((g) => g.author).filter((a): a is string => !!a))
  const sources = groups.length
  const documentWord = sources === 1 ? 'document' : 'documents'
  const authorPhrase =
    authors.size === 0
      ? 'with no named author'
      : authors.size === 1
        ? 'by one author'
        : `by ${authors.size} authors`

  return {
    sources,
    authors: authors.size,
    statement:
      `Compared ${sources} ${documentWord} ${authorPhrase}, all from your own library. ` +
      'Nothing outside it was searched, so sources agreeing here means these sources ' +
      'agree, not that no other view exists.',
  }
}

/**
 * The sources as prompt text, one block per source.
 *
 * Numbered by source and lettered by passage, so the model can cite "source 2"
 * and mean a document rather than a fragment. The instruction about
 * disagreement is here, with the sources, rather than only in the system
 * prompt: the system prompt says never to present one teacher's reading as a
 * tradition's settled position, which is policy, while this says what to do
 * with the two specific voices in front of it.
 */
export function sourcesBlock(groups: SourceGroup[]): string {
  return groups
    .map((group, i) => {
      const passages = group.passages
        .map((p, j) => `  (${String.fromCharCode(97 + j)}) "${p.content}"`)
        .join('\n')
      return `[Source ${i + 1}] ${group.label}\n${passages}`
    })
    .join('\n\n')
}

/**
 * Puts the server's scope statement on a turn, before the verifier reads it.
 *
 * Shaped like withPredictiveEscalation, and for the same reason that function
 * gives: anything merged into a turn goes in BEFORE the scripture gate, not
 * after it. This sentence carries no citation today, so nothing could be
 * fabricated through it -- but a mutation after the gate is one edit away from
 * carrying one, and that edit would fail no test and no build.
 *
 * Only set when a comparison is actually present and says the sources differ.
 * A scope line on a turn with nothing to compare would be a caption with no
 * picture, and `differs: false` needs no explaining to a member who was never
 * shown two positions.
 */
export function withSourceScope(object: unknown, statement: string | null): unknown {
  if (object === undefined || object === null || !statement) return object

  const turn = { ...(object as Record<string, unknown>) }
  const comparison = turn.source_comparison as { differs?: unknown } | null | undefined
  if (!comparison || comparison.differs !== true) return turn

  turn.source_comparison_scope = statement
  return turn
}

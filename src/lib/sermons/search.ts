/**
 * Retrieval over a church's own sermons.
 *
 * The churchId filter is the security boundary of this subsystem. MyVow's
 * promise to a church is that its preaching is never pooled with anyone
 * else's, and this function is the only thing standing behind that promise.
 *
 * Two deliberate choices:
 *
 * The filter is applied to sermon_chunks.churchId -- the denormalised column
 * -- rather than reached through a join, so no call site can omit it and no
 * later query rewrite can drop it silently.
 *
 * It is then applied AGAIN to sermons.churchId in the join condition. That is
 * redundant by design: if the denormalised column were ever written wrong, the
 * join catches it, and a single wrong row is a cross-church leak. The
 * neighbour query that follows is filtered on churchId for the same reason.
 *
 * Written in raw SQL because Prisma has no vector type, which makes this the
 * one place the filter could be got wrong by hand. That is why the integration
 * test constructs another church's chunk to be the NEARER match and asserts it
 * is never returned.
 *
 * WHAT A HIT CONTAINS. The vector match is on one passage, but a passage is a
 * slice of an argument: the claim can be in the matched passage and the verse
 * that grounds it in the next one. So a match is expanded to the whole point
 * it belongs to (sermons/stitching.ts) before it is screened or returned, and
 * `content` may therefore span several stored passages. `ordinal` stays the
 * passage that actually matched.
 *
 * ORDER MATTERS HERE. Stitching rejoins passages by arithmetic on the spans
 * the chunker recorded, so it must run on the content as stored. Screening
 * CUTS sentences out of a passage, which makes its length disagree with its
 * span -- so screening runs after stitching, never before, and the stored
 * findings are remapped into the stitched passage's frame on the way. The
 * alternative splices text at offsets that no longer mean anything.
 *
 * Every passage still leaves this function screened for scripture
 * (scripture-check.ts): a sentence carrying a verse the corpus cannot vouch
 * for has been cut. Screening lives here rather than at a call site so that
 * nothing -- the chat grounding today, an excerpt shown directly tomorrow --
 * can reach a passage without it. Rejoining first also means a citation split
 * across two passages is now screened as the whole citation it is.
 */
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import {
  screenSermonPassages,
  parseStoredFindings,
  type VerseLookup,
} from '@/lib/sermons/scripture-check'
import { stitchPassages, wholeArgument, type StitchablePart } from '@/lib/sermons/stitching'

export interface SermonHit {
  sermonId: string
  sermonTitle: string
  preacher: string | null
  /** The passage that matched. `content` may extend either side of it. */
  ordinal: number
  content: string
  similarity: number
}

// One source of truth for the width, so a query vector and a stored vector can
// never be checked against two different numbers.
export { EMBEDDING_DIMENSIONS } from './embedding-config'
import { EMBEDDING_DIMENSIONS } from './embedding-config'
export const DEFAULT_SEARCH_LIMIT = 6
/** One question can never pull a church's whole corpus into a prompt. */
export const MAX_SEARCH_LIMIT = 50

/**
 * Passages fetched either side of a match, to rejoin its argument.
 *
 * Stitching stops at the first clean edge and at its own character budget, so
 * it cannot use more than a handful. Four is slack over that bound, not a
 * second opinion about it.
 */
const NEIGHBOUR_WINDOW = 4

interface MatchRow {
  sermonId: string
  sermonTitle: string
  preacher: string | null
  ordinal: number
  similarity: number
}

interface NeighbourRow extends StitchablePart {
  sermonId: string
  storedFindings: unknown
}

export async function searchSermons(input: {
  churchId: string
  queryEmbedding: number[]
  limit?: number
  /** Seam for tests. Defaults to the seeded corpus. */
  lookupVerses?: VerseLookup
}): Promise<SermonHit[]> {
  if (input.queryEmbedding.length !== EMBEDDING_DIMENSIONS) {
    throw new Error(
      `Expected a ${EMBEDDING_DIMENSIONS}-dimension embedding, got ${input.queryEmbedding.length}.`
    )
  }
  if (!input.queryEmbedding.every((n) => Number.isFinite(n))) {
    throw new Error('Query embedding contains a non-finite value.')
  }

  const limit = Math.min(Math.max(input.limit ?? DEFAULT_SEARCH_LIMIT, 1), MAX_SEARCH_LIMIT)
  const vector = `[${input.queryEmbedding.join(',')}]`

  // Parameterised throughout. Only READY, non-taken-down sermons are visible,
  // so a partially embedded sermon cannot surface a fragment of itself and a
  // taken-down one is unreachable from the moment of takedown.
  const matches = await prisma.$queryRaw<MatchRow[]>(Prisma.sql`
    SELECT
      c."sermonId"                            AS "sermonId",
      s."title"                               AS "sermonTitle",
      s."preacher"                            AS "preacher",
      c."ordinal"                             AS "ordinal",
      1 - (c."embedding" <=> ${vector}::vector) AS "similarity"
    FROM "sermon_chunks" c
    JOIN "sermons" s
      ON s."id" = c."sermonId"
     AND s."churchId" = ${input.churchId}::uuid
    WHERE c."churchId" = ${input.churchId}::uuid
      AND s."status" = 'READY'::"SermonStatus"
      AND s."takedownAt" IS NULL
      AND c."embedding" IS NOT NULL
    ORDER BY c."embedding" <=> ${vector}::vector
    LIMIT ${limit}
  `)
  if (matches.length === 0) return []

  // The matched passages and their neighbours, in one read. churchId is
  // filtered here too: this query reaches passages the vector search never
  // scored, so it carries the same boundary rather than trusting the first.
  const neighbours = await prisma.sermonChunk.findMany({
    where: {
      churchId: input.churchId,
      OR: matches.map((m) => ({
        sermonId: m.sermonId,
        ordinal: { gte: m.ordinal - NEIGHBOUR_WINDOW, lte: m.ordinal + NEIGHBOUR_WINDOW },
      })),
    },
    select: {
      sermonId: true,
      ordinal: true,
      content: true,
      charStart: true,
      charEnd: true,
      continuesPrev: true,
      continuesNext: true,
      scriptureFindings: true,
    },
  })

  const bySermon = new Map<string, NeighbourRow[]>()
  for (const n of neighbours) {
    const row: NeighbourRow = {
      sermonId: n.sermonId,
      ordinal: n.ordinal,
      content: n.content,
      charStart: n.charStart,
      charEnd: n.charEnd,
      continuesPrev: n.continuesPrev,
      continuesNext: n.continuesNext,
      storedFindings: n.scriptureFindings,
    }
    const list = bySermon.get(n.sermonId)
    if (list) list.push(row)
    else bySermon.set(n.sermonId, [row])
  }

  const expanded: Array<MatchRow & { content: string; storedFindings: unknown; span: Span }> = []
  for (const match of matches) {
    const parts = bySermon.get(match.sermonId) ?? []
    const run = wholeArgument(parts, match.ordinal)
    // The matched passage is missing from its own sermon: nothing to return
    // for it. Cannot happen behind a transaction, but returning an empty
    // passage would be worse than returning one fewer hit.
    if (run.length === 0) continue

    const span = { start: run[0].charStart, end: run[run.length - 1].charEnd }
    expanded.push({
      ...match,
      content: stitchPassages(run),
      storedFindings: remapFindings(run as NeighbourRow[], span.start),
      span,
    })
  }

  // Two matches in one sermon often sit inside one argument, and would then
  // put the same text in a prompt twice. The better-scoring one keeps it.
  const kept = dropContainedSpans(expanded)

  const screened = await screenSermonPassages(kept, input.lookupVerses)
  return screened.map((s) => ({
    sermonId: s.sermonId,
    sermonTitle: s.sermonTitle,
    preacher: s.preacher,
    ordinal: s.ordinal,
    content: s.content,
    similarity: s.similarity,
  }))
}

interface Span {
  start: number
  end: number
}

/**
 * Moves each part's stored findings into the stitched passage's frame.
 *
 * A finding's `at` is an offset into the part it was stored on. The part sits
 * at `charStart` in the transcript and the stitched passage begins at
 * `stitchedStart`, so the same character is at `charStart + at -
 * stitchedStart` once the parts are rejoined. Pure arithmetic, because the
 * stitched text is a contiguous slice of the same transcript the offsets were
 * measured against.
 *
 * A finding that will not parse is dropped here and the live scan in screening
 * still sees the text, which is the same fail-closed behaviour as before.
 */
function remapFindings(run: NeighbourRow[], stitchedStart: number): unknown {
  const out: Array<{ kind: string; citation: string; excerpt: string; at: number }> = []
  for (const part of run) {
    for (const finding of parseStoredFindings(part.storedFindings) ?? []) {
      const at = part.charStart + finding.at - stitchedStart
      if (at >= 0) out.push({ ...finding, at })
    }
  }
  return out
}

/** Drops any hit whose text is wholly inside a better-scoring hit's. */
function dropContainedSpans<T extends { sermonId: string; similarity: number; span: Span }>(
  hits: T[]
): T[] {
  const byScore = [...hits].sort((a, b) => b.similarity - a.similarity)
  const kept: T[] = []
  for (const hit of byScore) {
    const covered = kept.some(
      (k) =>
        k.sermonId === hit.sermonId && k.span.start <= hit.span.start && k.span.end >= hit.span.end
    )
    if (!covered) kept.push(hit)
  }
  // Back to similarity order, which is the order callers and prompts expect.
  return kept.sort((a, b) => b.similarity - a.similarity)
}

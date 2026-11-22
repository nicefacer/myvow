/**
 * Retrieval over one library's own material.
 *
 * The ownerId filter is the security boundary of this subsystem. MyVow's
 * promise is that a library -- a congregation's, an institution's or a
 * person's -- is never pooled with anyone else's, and this function is the
 * only thing standing behind that promise.
 *
 * It used to filter on churchId. The move to ownerId is what lets a library
 * belong to something other than a congregation; the shape of the guard is
 * unchanged, and so is the reasoning for it.
 *
 * Two deliberate choices:
 *
 * The filter is applied to document_chunks.ownerId -- the denormalised column
 * -- rather than reached through a join, so no call site can omit it and no
 * later query rewrite can drop it silently. The column is maintained by the
 * sermon_chunks_owner_derived trigger rather than by whoever inserts, so a
 * writer outside the app cannot leave it wrong.
 *
 * It is then applied AGAIN to sermons.ownerId in the join condition. That is
 * redundant by design: if the denormalised column were ever written wrong, the
 * join catches it, and a single wrong row is a cross-library leak.
 *
 * churchId is still on both tables and is no longer read here. A later
 * migration drops it; until then a stale value cannot affect retrieval, which
 * is what the "follows ownerId, not a stale churchId" test pins.
 *
 * Written in raw SQL because Prisma has no vector type, which makes this the
 * one place the filter could be got wrong by hand. That is why the integration
 * test constructs another church's chunk to be the NEARER match and asserts it
 * is never returned.
 *
 * Every passage leaves this function screened for scripture
 * (scripture-check.ts): a sentence carrying a verse the corpus cannot vouch
 * for has been cut. Screening lives here rather than at a call site so that
 * nothing -- the chat grounding today, an excerpt shown directly tomorrow --
 * can reach a passage without it.
 */
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { screenSermonPassages, type VerseLookup } from '@/lib/sermons/scripture-check'

export interface SermonHit {
  sermonId: string
  sermonTitle: string
  /** Who said or wrote it. A sermon's preacher, a book's author. */
  author: string | null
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

export async function searchSermons(input: {
  /** The library to search. See src/lib/knowledge/owner.ts. */
  ownerId: string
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
  const rows = await prisma.$queryRaw<Array<SermonHit & { storedFindings: unknown }>>(Prisma.sql`
    SELECT
      c."documentId"                          AS "sermonId",
      s."title"                               AS "sermonTitle",
      s."author"                              AS "author",
      c."ordinal"                             AS "ordinal",
      c."content"                             AS "content",
      c."scriptureFindings"                   AS "storedFindings",
      1 - (c."embedding" <=> ${vector}::vector) AS "similarity"
    FROM "document_chunks" c
    JOIN "knowledge_documents" s
      ON s."id" = c."documentId"
     AND s."ownerId" = ${input.ownerId}::uuid
    WHERE c."ownerId" = ${input.ownerId}::uuid
      AND s."status" = 'READY'::"SermonStatus"
      AND s."takedownAt" IS NULL
      AND c."embedding" IS NOT NULL
    ORDER BY c."embedding" <=> ${vector}::vector
    LIMIT ${limit}
  `)

  // A passage left with nothing after screening is dropped, so a caller may
  // receive fewer hits than the limit.
  return screenSermonPassages(rows, input.lookupVerses)
}

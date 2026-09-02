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
 * join catches it, and a single wrong row is a cross-church leak.
 *
 * Written in raw SQL because Prisma has no vector type, which makes this the
 * one place the filter could be got wrong by hand. That is why the integration
 * test constructs another church's chunk to be the NEARER match and asserts it
 * is never returned.
 */
import { PrismaClient, Prisma } from '@prisma/client'

const prisma = new PrismaClient()

export interface SermonHit {
  sermonId: string
  sermonTitle: string
  preacher: string | null
  ordinal: number
  content: string
  similarity: number
}

export const EMBEDDING_DIMENSIONS = 1536
export const DEFAULT_SEARCH_LIMIT = 6
/** One question can never pull a church's whole corpus into a prompt. */
export const MAX_SEARCH_LIMIT = 50

export async function searchSermons(input: {
  churchId: string
  queryEmbedding: number[]
  limit?: number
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
  return prisma.$queryRaw<SermonHit[]>(Prisma.sql`
    SELECT
      c."sermonId"                            AS "sermonId",
      s."title"                               AS "sermonTitle",
      s."preacher"                            AS "preacher",
      c."ordinal"                             AS "ordinal",
      c."content"                             AS "content",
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
}

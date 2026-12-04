/**
 * Retrieval over one denomination's contributed corpus.
 *
 * Two boundaries, not one, and they are independent. A sermon search has only
 * the first.
 *
 * TENANCY. The denominationId filter is applied to resource_chunks, the
 * denormalised column, so no call site can omit it and no later rewrite can
 * drop it silently. It is then applied AGAIN to knowledge_resources in the
 * join condition, and again to the grant -- redundant by design, as in
 * searchSermons: if a denormalised value were ever wrong the join catches it,
 * and one wrong row is a cross-tenant leak. A trigger in migration
 * 20261114120000 refuses a mismatched copy outright, so all three now agree by
 * construction; the belt stays on anyway, because the day it is removed is the
 * day the trigger is dropped by a migration nobody read.
 *
 * PERMISSION. A passage is returned only while a LIVE grant allows indexing
 * and quotation, is past its embargo and not past its expiry. This is the
 * second boundary and it is the one that cannot be moved into application
 * code: a contributor who ticked "findable" but not "quotable" has said
 * something specific, and an answer that quotes them anyway is a breach of the
 * grant they signed rather than a bug in a filter.
 *
 * Both are in raw SQL because Prisma has no vector type, which makes this the
 * one place either could be got wrong by hand. That is why the integration
 * test builds another denomination's passage, and an unpermitted passage of
 * this one, to be the NEARER vector match, and asserts neither is returned.
 *
 * Every passage leaves here screened for scripture, by the same screener the
 * sermon corpus uses: a sentence carrying a verse the WEB corpus cannot vouch
 * for has been cut. Screening lives here rather than at a call site so nothing
 * -- chat grounding today, an excerpt shown directly tomorrow -- can reach a
 * passage without it.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { screenSermonPassages, type VerseLookup } from '@/lib/sermons/scripture-check'
import { EMBEDDING_DIMENSIONS } from '@/lib/sermons/embedding-config'
import type { ScriptureContext } from '@/lib/scripture/context'

export { EMBEDDING_DIMENSIONS }
export const DEFAULT_SEARCH_LIMIT = 6
/** One question can never pull a denomination's whole corpus into a prompt. */
export const MAX_SEARCH_LIMIT = 50

export interface KnowledgeHit {
  resourceId: string
  chunkId: string
  /**
   * Which library this passage came from.
   *
   * Carried on the hit rather than inferred by the caller, because a caller
   * that searches two libraries and merges the results cannot tell afterwards
   * which denomination a given passage belongs to -- and the attribution row
   * it writes needs exactly that.
   */
  denominationId: string
  title: string
  /** The stored credit line from the live grant. Never rebuilt at read time. */
  attributedAs: string
  contributorId: string
  contributorName: string
  resourceType: string
  issuedOn: Date | null
  ordinal: number
  content: string
  similarity: number
  /** Whether a reader may be shown the whole text, not only this passage. */
  fullTextAllowed: boolean
}

export async function searchKnowledge(input: {
  denominationId: string
  queryEmbedding: number[]
  limit?: number
  /** Restrict to one language. Omitted, every language is searched. */
  language?: string
  /**
   * Which canon and edition this library reads. Required, not defaulted:
   * src/lib/scripture/context.ts forbids falling back to the platform
   * context on the answer path, because a turn that did so silently would
   * answer one tradition out of another's Bible.
   */
  scripture: ScriptureContext
  /** Seam for tests. Defaults to the seeded corpus. */
  lookupVerses?: VerseLookup
  /** Seam for tests. Defaults to the database clock via NOW(). */
  now?: Date
}): Promise<KnowledgeHit[]> {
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
  // The database clock, like claimNextJob's runAfter comparison: an embargo
  // measured against the application's clock would lift early or late by
  // whatever the skew happens to be.
  const at = input.now ? Prisma.sql`${input.now}::timestamptz` : Prisma.sql`NOW()`
  const languageFilter = input.language
    ? Prisma.sql`AND r."language" = ${input.language.toLowerCase()}`
    : Prisma.empty

  const rows = await prisma.$queryRaw<Array<KnowledgeHit & { storedFindings: unknown }>>(Prisma.sql`
    SELECT
      c."resourceId"                           AS "resourceId",
      c."id"                                   AS "chunkId",
      c."denominationId"                       AS "denominationId",
      r."title"                                AS "title",
      g."attributionText"                      AS "attributedAs",
      k."id"                                   AS "contributorId",
      k."displayName"                          AS "contributorName",
      r."resourceType"::text                   AS "resourceType",
      r."issuedOn"                             AS "issuedOn",
      c."ordinal"                              AS "ordinal",
      c."content"                              AS "content",
      c."scriptureFindings"                    AS "storedFindings",
      g."allowFullTextDisplay"                 AS "fullTextAllowed",
      1 - (c."embedding" <=> ${vector}::vector) AS "similarity"
    FROM "resource_chunks" c
    JOIN "knowledge_resources" r
      ON r."id" = c."resourceId"
     AND r."denominationId" = ${input.denominationId}::uuid
    JOIN "knowledge_contributors" k
      ON k."id" = r."contributorId"
     AND k."denominationId" = ${input.denominationId}::uuid
    JOIN "resource_permission_grants" g
      ON g."resourceId" = r."id"
     AND g."denominationId" = ${input.denominationId}::uuid
     AND g."supersededAt" IS NULL
    WHERE c."denominationId" = ${input.denominationId}::uuid
      AND r."status" = 'READY'::"ResourceStatus"
      AND r."withdrawnAt" IS NULL
      -- A suspended or withdrawn contributor's material stops being served
      -- without anyone having to walk their resources.
      AND k."status" = 'VERIFIED'::"ContributorStatus"
      AND g."allowIndexing" = TRUE
      AND g."allowQuotation" = TRUE
      AND (g."embargoUntil" IS NULL OR g."embargoUntil" <= ${at})
      AND (g."expiresAt" IS NULL OR g."expiresAt" > ${at})
      AND c."embedding" IS NOT NULL
      ${languageFilter}
    ORDER BY c."embedding" <=> ${vector}::vector
    LIMIT ${limit}
  `)

  // A passage left with nothing after screening is dropped, so a caller may
  // receive fewer hits than the limit.
  return screenSermonPassages(rows, { lookup: input.lookupVerses, scripture: input.scripture })
}

/**
 * The resources a training run may use, as ids.
 *
 * Separate from retrieval, and deliberately narrower: it asks for
 * allowModelTraining, which no other permission implies and which the portal
 * warns cannot be undone. Returned as ids rather than text so that the export
 * step is a second, explicit act -- nothing here hands a corpus to a training
 * job as a side effect of asking what is eligible.
 *
 * Commercial use is required too. MyVow charges for what this model serves, so
 * a grant that excluded paid products would not permit training the model that
 * powers them.
 */
export async function trainingEligibleResourceIds(input: {
  denominationId: string
  now?: Date
}): Promise<string[]> {
  const now = input.now ?? new Date()
  const rows = await prisma.resourcePermissionGrant.findMany({
    where: {
      denominationId: input.denominationId,
      supersededAt: null,
      allowModelTraining: true,
      allowCommercialUse: true,
      OR: [{ embargoUntil: null }, { embargoUntil: { lte: now } }],
      AND: [{ OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }],
      resource: { status: 'READY', withdrawnAt: null },
      contributor: { status: 'VERIFIED' },
    },
    select: { resourceId: true },
  })
  return rows.map((r) => r.resourceId)
}

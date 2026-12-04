/**
 * Retrieval across organisations, traditions and tenants.
 *
 * Requirement 2 of the brief: find the sermons, lectures, debates and articles
 * that actually discuss a subject. Unlike searchSermons, which is scoped to one
 * church by construction, this reads every source the VIEWER may read -- which
 * is the whole point of a comparison engine, and the reason the predicate is
 * built in exactly one place (src/lib/theology/visibility.ts).
 *
 * Why a UNION rather than one table
 * =================================
 * Two kinds of source, with their text in two places on purpose:
 *
 *   a published sermon  -> document_chunks. The text is NOT copied into
 *                          source_passages. Copying it would create a second
 *                          place a takedown has to reach, and the existing
 *                          takedown path -- which purges chunks -- would then
 *                          leave a published copy behind. One copy, one
 *                          takedown, no new failure mode.
 *   an institutional work -> source_passages.
 *
 * So the ranking reads both and merges. Costlier than one table; correct by
 * construction rather than by remembering to delete twice.
 *
 * The tenancy filter, applied three times
 * =======================================
 * As in searchSermons, redundantly and deliberately:
 *
 *   1. on the passage row being ranked (source_passages.visibility/churchId,
 *      kept true by a database trigger), so no call site can omit it;
 *   2. again on theological_sources in the join condition, so a denormalised
 *      column written wrong is caught rather than leaked;
 *   3. and for the sermon half, the sermon must itself be READY and not taken
 *      down, so an in-flight or withdrawn sermon cannot surface a fragment.
 *
 * One wrong row here is a cross-church leak, which is why the integration test
 * constructs another tenant's PRIVATE passage to be the NEAREST vector match
 * and asserts it is never returned.
 *
 * Every passage leaves this function screened for scripture, by the same
 * screening the sermon path uses (src/lib/sermons/scripture-check.ts). A
 * sentence carrying a verse the corpus cannot vouch for has been cut before
 * the text reaches a reader or a prompt.
 */
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { EMBEDDING_DIMENSIONS } from '@/lib/sermons/embedding-config'
import { screenSermonPassages, type VerseLookup } from '@/lib/sermons/scripture-check'
import { visibilitySql, type ComparisonScope } from '@/lib/theology/visibility'
import type { BriefPassage, SourceKind } from '@/lib/theology/types'
import type { ScriptureContext } from '@/lib/scripture/context'

export { EMBEDDING_DIMENSIONS }

export const DEFAULT_COMPARISON_LIMIT = 12

/**
 * One question can never pull the whole corpus into a prompt. Higher than the
 * sermon limit because a comparison is reaching across organisations and needs
 * breadth to be worth anything, and still bounded.
 */
export const MAX_COMPARISON_LIMIT = 60

interface RawRow {
  sourceId: string
  sourceTitle: string
  author: string
  kind: SourceKind
  organisationName: string | null
  traditionName: string | null
  churchId: string | null
  ordinal: number
  content: string
  locator: string | null
  similarity: number
  storedFindings: unknown
}

export async function searchComparableSources(input: {
  scope: ComparisonScope
  queryEmbedding: number[]
  limit?: number
  /** Restrict to these source ids, e.g. the works a question's holders cite. */
  sourceIds?: string[]
  /** Which canon and edition the READER reads. See knowledge/search.ts. */
  scripture: ScriptureContext
  /** Seam for tests. Defaults to the seeded corpus. */
  lookupVerses?: VerseLookup
}): Promise<BriefPassage[]> {
  if (input.queryEmbedding.length !== EMBEDDING_DIMENSIONS) {
    throw new Error(
      `Expected a ${EMBEDDING_DIMENSIONS}-dimension embedding, got ${input.queryEmbedding.length}.`
    )
  }
  if (!input.queryEmbedding.every((n) => Number.isFinite(n))) {
    throw new Error('Query embedding contains a non-finite value.')
  }

  // Nothing readable means nothing to query. Returning early rather than
  // sending a WHERE FALSE is cheaper and says the same thing.
  if (input.scope.bands.length === 0) return []

  const limit = Math.min(
    Math.max(input.limit ?? DEFAULT_COMPARISON_LIMIT, 1),
    MAX_COMPARISON_LIMIT
  )
  const vector = `[${input.queryEmbedding.join(',')}]`

  // An explicitly empty restriction list means "no sources", not "all
  // sources". An undefined one means no restriction. Collapsing the two is how
  // a filter becomes a no-op.
  if (input.sourceIds && input.sourceIds.length === 0) return []
  const sourceFilter = input.sourceIds
    ? Prisma.sql`AND src."id" = ANY(${input.sourceIds}::uuid[])`
    : Prisma.empty

  // The passage-row filter, and the same filter again on the source row.
  const passageVisible = visibilitySql(input.scope, {
    visibility: Prisma.sql`p."visibility"`,
    churchId: Prisma.sql`p."churchId"`,
  })
  const sourceVisible = visibilitySql(input.scope, {
    visibility: Prisma.sql`src."visibility"`,
    churchId: Prisma.sql`src."churchId"`,
  })
  const sermonSourceVisible = visibilitySql(input.scope, {
    visibility: Prisma.sql`src."visibility"`,
    churchId: Prisma.sql`src."churchId"`,
  })

  // Parameterised throughout. Only READY, non-withdrawn sources are visible,
  // so a source still being indexed cannot surface a fragment of itself.
  const rows = await prisma.$queryRaw<RawRow[]>(Prisma.sql`
    WITH institutional AS (
      SELECT
        src."id"                                  AS "sourceId",
        src."title"                               AS "sourceTitle",
        src."author"                              AS "author",
        src."kind"::text                          AS "kind",
        org."name"                                AS "organisationName",
        trad."name"                               AS "traditionName",
        src."churchId"                            AS "churchId",
        p."ordinal"                               AS "ordinal",
        p."content"                               AS "content",
        p."locator"                               AS "locator",
        p."scriptureFindings"                     AS "storedFindings",
        1 - (p."embedding" <=> ${vector}::vector) AS "similarity"
      FROM "source_passages" p
      JOIN "theological_sources" src
        ON src."id" = p."sourceId"
       AND ${sourceVisible}
      LEFT JOIN "source_organisations" org ON org."id" = src."organisationId"
      LEFT JOIN "theological_traditions" trad ON trad."id" = src."traditionId"
      WHERE ${passageVisible}
        AND src."status" = 'READY'::"TheologicalSourceStatus"
        AND src."withdrawnAt" IS NULL
        AND p."embedding" IS NOT NULL
        ${sourceFilter}
      ORDER BY p."embedding" <=> ${vector}::vector
      LIMIT ${limit}
    ),
    sermon_backed AS (
      SELECT
        src."id"                                  AS "sourceId",
        src."title"                               AS "sourceTitle",
        src."author"                              AS "author",
        src."kind"::text                          AS "kind",
        org."name"                                AS "organisationName",
        trad."name"                               AS "traditionName",
        src."churchId"                            AS "churchId",
        c."ordinal"                               AS "ordinal",
        c."content"                               AS "content",
        NULL::varchar                             AS "locator",
        c."scriptureFindings"                     AS "storedFindings",
        1 - (c."embedding" <=> ${vector}::vector) AS "similarity"
      FROM "theological_sources" src
      JOIN "knowledge_documents" s
        ON s."id" = src."sermonId"
       AND s."churchId" = src."churchId"
      JOIN "document_chunks" c
        ON c."documentId" = s."id"
       AND c."churchId" = s."churchId"
      LEFT JOIN "source_organisations" org ON org."id" = src."organisationId"
      LEFT JOIN "theological_traditions" trad ON trad."id" = src."traditionId"
      WHERE ${sermonSourceVisible}
        AND src."sermonId" IS NOT NULL
        AND src."status" = 'READY'::"TheologicalSourceStatus"
        AND src."withdrawnAt" IS NULL
        AND s."status" = 'READY'::"SermonStatus"
        AND s."takedownAt" IS NULL
        AND c."embedding" IS NOT NULL
        ${sourceFilter}
      ORDER BY c."embedding" <=> ${vector}::vector
      LIMIT ${limit}
    )
    SELECT * FROM institutional
    UNION ALL
    SELECT * FROM sermon_backed
    ORDER BY "similarity" DESC
    LIMIT ${limit}
  `)

  // Screened by the same pass the sermon path uses. screenSermonPassages is
  // generic over anything carrying `content` and `storedFindings`, so these
  // rows go through it unchanged and come back with the unvouched-for
  // sentences cut and the findings column stripped. A passage left with
  // nothing is dropped, so a caller may receive fewer hits than the limit.
  const screened = await screenSermonPassages(rows, {
    lookup: input.lookupVerses,
    scripture: input.scripture,
  })

  return screened.map((row) => ({
    sourceId: row.sourceId,
    sourceTitle: row.sourceTitle,
    author: row.author,
    kind: row.kind,
    organisationName: row.organisationName,
    traditionName: row.traditionName,
    content: row.content,
    locator: row.locator,
    similarity: row.similarity,
    isOwnChurch: row.churchId != null && input.scope.tenantChurchIds.includes(row.churchId),
  }))
}

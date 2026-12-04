/**
 * Retrieval over one library's own material, by meaning and by word.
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
 * Two deliberate choices about that filter, and they are repeated in EVERY
 * arm below rather than factored into one helper that each arm calls:
 *
 * The filter is applied to document_chunks.ownerId -- the denormalised column
 * -- rather than reached through a join, so no call site can omit it and no
 * later query rewrite can drop it silently. The column is maintained by the
 * document_chunk_owner_from_document trigger rather than by whoever inserts,
 * so a writer outside the app cannot leave it wrong.
 *
 * It is then applied AGAIN to knowledge_documents.ownerId in the join
 * condition. That is redundant by design: if the denormalised column were ever
 * written wrong, the join catches it, and a single wrong row is a
 * cross-library leak.
 *
 * churchId is still on both tables and is no longer read here. A later
 * migration drops it; until then a stale value cannot affect retrieval, which
 * is what the "follows ownerId, not a stale churchId" test pins.
 *
 * Written in raw SQL because Prisma has no vector type, which makes this the
 * one place the filter could be got wrong by hand. That is why the integration
 * tests construct another library's chunk to be the NEARER match -- for each
 * arm separately -- and assert it is never returned. A second retrieval path
 * is a second chance to leak, so each one is leak-tested on its own before
 * anything is fused: a fused result that happens not to leak tells you nothing
 * about whether one of its inputs did.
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
import { scriptureContextFor } from '@/lib/knowledge/tradition'
import { formatCitation, parseCitations } from '@/lib/scripture/citations'

/** Which retrieval path found a passage. More than one is the common case. */
export type SearchArm = 'vector' | 'keyword' | 'citation'

export interface SermonHit {
  sermonId: string
  sermonTitle: string
  /** Who said or wrote it. A sermon's preacher, a book's author. */
  author: string | null
  ordinal: number
  content: string
  /**
   * Cosine similarity to the query embedding.
   *
   * Populated for every hit, including one found only by keyword: both arms
   * require a stored embedding, so the figure is always available and always
   * means the same thing. It is NOT what the results are ordered by any more
   * -- `fusedScore` is -- and reading it as a ranking would be wrong.
   */
  similarity: number
  /** The Reciprocal Rank Fusion score the ordering is by. */
  fusedScore: number
  /** Which arms found this passage, in a stable order. */
  foundBy: SearchArm[]
}

// One source of truth for the width, so a query vector and a stored vector can
// never be checked against two different numbers.
export { EMBEDDING_DIMENSIONS } from './embedding-config'
import { EMBEDDING_DIMENSIONS } from './embedding-config'
export const DEFAULT_SEARCH_LIMIT = 6
/** One question can never pull a library's whole corpus into a prompt. */
export const MAX_SEARCH_LIMIT = 50

/**
 * The constant in Reciprocal Rank Fusion's 1/(k + rank).
 *
 * 60 is the value from the paper the method comes from (Cormack, Clarke and
 * Buettcher, 2009) and is the conventional default. What it buys: a large k
 * flattens the curve, so being first rather than third in one arm matters less
 * than appearing in both arms at all. That is the behaviour wanted here --
 * agreement between a semantic and a lexical match is better evidence than a
 * narrow win in either.
 */
export const RRF_K = 60

/**
 * How many candidates each arm fetches per requested hit.
 *
 * Fusion needs more candidates than it returns, or a passage ranked seventh by
 * one arm and first by the other never gets the chance to be fused upward. It
 * widens the candidate pool and NOT the number of passages that reach a
 * prompt: the final slice is still `limit`, still capped by MAX_SEARCH_LIMIT.
 */
export const CANDIDATE_MULTIPLIER = 3
/** An absolute ceiling on one arm's fetch, so a wide limit cannot read a corpus. */
export const MAX_CANDIDATES_PER_ARM = 60

/** A row as an arm returns it, before fusion. */
type ArmRow = {
  chunkId: string
  sermonId: string
  sermonTitle: string
  author: string | null
  ordinal: number
  content: string
  similarity: number
  storedFindings: unknown
}

function assertEmbedding(queryEmbedding: number[]): void {
  if (queryEmbedding.length !== EMBEDDING_DIMENSIONS) {
    throw new Error(
      `Expected a ${EMBEDDING_DIMENSIONS}-dimension embedding, got ${queryEmbedding.length}.`
    )
  }
  if (!queryEmbedding.every((n) => Number.isFinite(n))) {
    throw new Error('Query embedding contains a non-finite value.')
  }
}

function clampLimit(limit: number | undefined): number {
  return Math.min(Math.max(limit ?? DEFAULT_SEARCH_LIMIT, 1), MAX_SEARCH_LIMIT)
}

/**
 * How many candidates one arm fetches for a requested `limit`.
 *
 * Exported so the two bounds can be asserted directly rather than inferred
 * from query behaviour: the multiplier is what makes fusion able to promote a
 * passage both arms rank moderately, and the ceiling is what stops a caller
 * asking for MAX_SEARCH_LIMIT hits from reading several hundred passages of
 * text per question.
 */
export function candidatesFor(limit: number): number {
  return Math.min(limit * CANDIDATE_MULTIPLIER, MAX_CANDIDATES_PER_ARM)
}

/**
 * Nearest neighbours by embedding: the arm that finds a passage about what was
 * asked without sharing its words.
 */
export async function vectorArm(input: {
  ownerId: string
  queryEmbedding: number[]
  candidates: number
}): Promise<ArmRow[]> {
  const vector = `[${input.queryEmbedding.join(',')}]`
  // Parameterised throughout. Only READY, non-taken-down documents are
  // visible, so a partially embedded document cannot surface a fragment of
  // itself and a taken-down one is unreachable from the moment of takedown.
  return prisma.$queryRaw<ArmRow[]>(Prisma.sql`
    SELECT
      c."id"                                  AS "chunkId",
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
    ORDER BY c."embedding" <=> ${vector}::vector, c."id"
    LIMIT ${input.candidates}
  `)
}

/**
 * Exact words: the arm that finds a proper noun, a hymn title, a verse
 * reference written out, a phrase the member half-remembers.
 *
 * The query is ANY of the member's terms, not all of them, and this is the
 * decision that makes the arm work at all. websearch_to_tsquery and
 * plainto_tsquery both join terms with AND, so a member's actual message --
 * forty words about their marriage -- becomes a query demanding all forty
 * words in one passage, which matches nothing, ever. The arm would be present,
 * cost a query per turn, and contribute nothing; and because retrieval would
 * still return the vector arm's results, nothing would look broken. It was
 * built that way first and a test of a real fixture is what caught it.
 *
 * Raw text still never reaches to_tsquery's parser. to_tsvector is used to
 * split the text into lexemes -- it accepts anything, where to_tsquery raises
 * a syntax error on an ampersand, an unbalanced bracket or a stray colon, and
 * a 500 at the moment a member asks for help is the worst time for one -- and
 * only those lexemes, each quoted, are assembled into the query. Text that
 * yields no lexemes at all (every word a stopword) gives NULL, which matches
 * nothing without raising.
 *
 * Ranking is by cover density (ts_rank_cd), which is what recovers most of
 * what AND would have given: a passage carrying more of the query's terms,
 * closer together, outranks one carrying a single term in isolation. So a hymn
 * title still beats a scattered coincidence of its words, through the ordering
 * rather than through the matching.
 *
 * The same `embedding IS NOT NULL` condition as the vector arm, deliberately.
 * A chunk whose embedding has not been written yet is mid-ingest, and letting
 * the keyword arm return it would make a document's results depend on how far
 * a background job had got: searchable by word at one moment, by meaning a
 * minute later. A document becomes retrievable at one moment instead.
 */
export async function keywordArm(input: {
  ownerId: string
  queryText: string
  queryEmbedding: number[]
  candidates: number
}): Promise<ArmRow[]> {
  const text = input.queryText.trim()
  // An empty query matches nothing, so the round trip is skipped rather than
  // spent proving it.
  if (!text) return []
  const vector = `[${input.queryEmbedding.join(',')}]`

  return prisma.$queryRaw<ArmRow[]>(Prisma.sql`
    WITH q AS (
      SELECT to_tsquery('english', string_agg(quote_literal(lexeme), ' | ')) AS query
      FROM unnest(to_tsvector('english', ${text})) AS t(lexeme, positions, weights)
    )
    SELECT
      c."id"                                  AS "chunkId",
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
    CROSS JOIN q
    WHERE c."ownerId" = ${input.ownerId}::uuid
      AND s."status" = 'READY'::"SermonStatus"
      AND s."takedownAt" IS NULL
      AND c."embedding" IS NOT NULL
      AND c."contentSearch" @@ q.query
    ORDER BY
      ts_rank_cd(c."contentSearch", q.query) DESC,
      c."id"
    LIMIT ${input.candidates}
  `)
}

/**
 * A reference, matched as a reference.
 *
 * "What has been taught on Ephesians 5:25" is a lookup, and neither other arm
 * answers it. The vector arm returns passages thematically about marriage. The
 * keyword arm matches the tokens "ephesians", "5" and "25" wherever they fall,
 * so Ephesians 5:2 and a sermon mentioning twenty-five people both qualify. A
 * citation is structured data, so it is compared as a canonical string against
 * an index of canonical strings.
 *
 * The query's citations are parsed under the library's OWN canon, the same
 * canon the index was written under. Parsing under one canon and matching
 * against an index built under another would silently answer nothing for every
 * deuterocanonical reference a parish asked about.
 *
 * Ordered by how many of the query's citations a passage carries, so a sermon
 * covering the whole of a member's question outranks one touching a corner of
 * it.
 */
export async function citationArm(input: {
  ownerId: string
  citations: string[]
  queryEmbedding: number[]
  candidates: number
}): Promise<ArmRow[]> {
  if (input.citations.length === 0) return []
  const vector = `[${input.queryEmbedding.join(',')}]`
  const wanted = Prisma.sql`ARRAY[${Prisma.join(input.citations)}]::text[]`

  return prisma.$queryRaw<ArmRow[]>(Prisma.sql`
    SELECT
      c."id"                                  AS "chunkId",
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
      AND c."citations" && ${wanted}
    ORDER BY
      cardinality(ARRAY(
        SELECT unnest(c."citations") INTERSECT SELECT unnest(${wanted})
      )) DESC,
      c."id"
    LIMIT ${input.candidates}
  `)
}

/**
 * Reciprocal Rank Fusion over the arms' orderings.
 *
 * Fused on RANK, never on the arms' own scores. Cosine similarity runs roughly
 * 0 to 1 and ts_rank_cd has no upper bound at all, so adding or averaging them
 * would hand the ordering to whichever measure happened to have the wider
 * range -- and the ranking would then shift with corpus size and document
 * length rather than with relevance. Rank is the one thing the two arms
 * express comparably.
 *
 * A passage missing from an arm contributes nothing for that arm rather than a
 * penalty, so one arm finding something the other cannot is a reason to
 * surface it, not to suppress it.
 *
 * Ties break on chunk id, so the same corpus and query give the same order
 * twice. Without it two passages with identical fused scores would come back
 * in whatever order the arms happened to produce.
 */
export function fuseRrf(
  arms: Array<{ arm: SearchArm; rows: ArmRow[] }>,
  k: number = RRF_K
): Array<ArmRow & { fusedScore: number; foundBy: SearchArm[] }> {
  const byChunk = new Map<string, ArmRow & { fusedScore: number; foundBy: SearchArm[] }>()

  for (const { arm, rows } of arms) {
    rows.forEach((row, index) => {
      const rank = index + 1
      const contribution = 1 / (k + rank)
      const existing = byChunk.get(row.chunkId)
      if (existing) {
        existing.fusedScore += contribution
        if (!existing.foundBy.includes(arm)) existing.foundBy.push(arm)
        return
      }
      byChunk.set(row.chunkId, { ...row, fusedScore: contribution, foundBy: [arm] })
    })
  }

  return [...byChunk.values()].sort(
    (a, b) => b.fusedScore - a.fusedScore || a.chunkId.localeCompare(b.chunkId)
  )
}

/**
 * Hybrid retrieval over one library.
 *
 * `queryText` is required, not optional. Optional would mean a call site that
 * forgot it got vector-only retrieval and no indication that half the search
 * was not running -- the failure would look like poor relevance, which is the
 * hardest kind of bug to attribute. Pass an empty string to mean "no text",
 * which is a decision rather than an omission.
 */
export async function searchSermons(input: {
  /** The library to search. See src/lib/knowledge/owner.ts. */
  ownerId: string
  queryEmbedding: number[]
  queryText: string
  limit?: number
  /** Seam for tests. Defaults to the seeded corpus. */
  lookupVerses?: VerseLookup
}): Promise<SermonHit[]> {
  assertEmbedding(input.queryEmbedding)

  const limit = clampLimit(input.limit)
  const candidates = candidatesFor(limit)

  // Resolved once, before the arms run, and used by both the citation arm and
  // the screening below. The citation arm must parse the member's references
  // under the same canon the index was written under, or every
  // deuterocanonical reference a parish asks about silently matches nothing.
  const scripture = await scriptureContextFor(input.ownerId)
  const queryCitations = parseCitations(input.queryText, scripture.canon).map(formatCitation)

  const [vector, keyword, citation] = await Promise.all([
    vectorArm({ ownerId: input.ownerId, queryEmbedding: input.queryEmbedding, candidates }),
    keywordArm({
      ownerId: input.ownerId,
      queryText: input.queryText,
      queryEmbedding: input.queryEmbedding,
      candidates,
    }),
    citationArm({
      ownerId: input.ownerId,
      citations: queryCitations,
      queryEmbedding: input.queryEmbedding,
      candidates,
    }),
  ])

  const fused = fuseRrf([
    { arm: 'vector', rows: vector },
    { arm: 'keyword', rows: keyword },
    { arm: 'citation', rows: citation },
  ]).slice(0, limit)

  // Screened against the library's OWN canon AND edition, resolved here rather
  // than taken as arguments: this function already knows which library it is
  // searching, and a context passed in is a thing that can disagree with it.
  // Without this the screening ran against the 66-book list and the platform's
  // edition whatever the library read, so a Catholic library's faithful Sirach
  // quotation was cut out of its own passage.
  //
  // A passage left with nothing after screening is dropped, so a caller may
  // receive fewer hits than the limit.
  return screenSermonPassages(fused, { lookup: input.lookupVerses, scripture })
}

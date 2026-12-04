/**
 * The Theological Source Comparison Engine.
 *
 * The thing a preacher asks "what is the biblical position on divorce and
 * remarriage?" and gets a research brief back from, rather than one retrieved
 * sermon presented as the final word.
 *
 * What it does, in order, and why that order
 * ==========================================
 *   1. Resolve who is asking into a ComparisonScope. Nothing is read before
 *      this: the scope decides what the rest of the function may even see.
 *   2. Find the curated question, by id or from the query's own words.
 *   3. Load its positions, holders and arguments at that scope, with each
 *      argument's citations verified against the verse corpus.
 *   4. Pull the anchor passages from the corpus. Scripture first, so a reader
 *      meets the text before anybody's reading of it.
 *   5. Retrieve passages across every source the viewer may read -- their own
 *      church's published preaching, other congregations', colleges',
 *      journals' -- so the brief shows what is being said and not only what
 *      has been catalogued.
 *   6. Compute the contested and distinctive passages, the evidence mix and
 *      the traditions represented.
 *   7. Record that a brief was assembled, as counts and a query hash. Never
 *      the question text: see ComparisonBriefRun in schema.prisma.
 *
 * What it deliberately does not do
 * ================================
 * It does not decide which position is right, and it does not ask a model to.
 * It does not infer agreement from citation overlap (see analysis.ts). It does
 * not invent a position nobody has curated. Those three refusals are the
 * product: a young preacher learning to study a hard subject needs the
 * landscape and the sources, not a conclusion to copy.
 */
import crypto from 'crypto'
import { prisma } from '@/lib/prisma'
import { formatCitation, parseCitations } from '@/lib/scripture/citations'
import { analysePositions, briefCaveats } from '@/lib/theology/analysis'
import {
  corpusVerseResolver,
  findQuestionForQuery,
  loadQuestionBrief,
  resolveAnchorScripture,
} from '@/lib/theology/questions'
import { searchComparableSources, DEFAULT_COMPARISON_LIMIT } from '@/lib/theology/search'
import { scopeBands, type ComparisonScope } from '@/lib/theology/visibility'
import type { ComparisonBrief } from '@/lib/theology/types'
import type { ScriptureContext } from '@/lib/scripture/context'

/** Embeds the query. Injected so the engine is testable without a model. */
export type QueryEmbedder = (text: string) => Promise<number[]>

/**
 * Normalises a query before hashing it, so "Divorce and remarriage?" and
 * "divorce and remarriage" are one subject in the analytics rather than two.
 */
export function normaliseQuery(query: string): string {
  return query.trim().toLowerCase().replace(/\s+/g, ' ')
}

/**
 * SHA-256 of the normalised query.
 *
 * The audit row stores this and never the query. A member asking "can I
 * remarry after what my husband did" has told the platform something about
 * their marriage, and the table is read for product analytics by people with
 * no business knowing it. The hash still answers what analytics actually asks
 * -- how often a subject is researched, whether briefs come back empty.
 */
export function hashQuery(query: string): string {
  return crypto.createHash('sha256').update(normaliseQuery(query)).digest('hex')
}

export interface CompareInput {
  scope: ComparisonScope
  /** The curated question, when the caller already knows which it is. */
  questionId?: string
  /** What was actually asked. Used to find the question and to retrieve. */
  query?: string
  /** Pseudonymous subject token for the audit row. Never a user id. */
  subjectId?: string | null
  /** Which tenant's scope this was assembled under, for the audit row. */
  churchId?: string | null
  passageLimit?: number
  /** Omit to skip retrieval: a brief of curated positions alone is valid. */
  embed?: QueryEmbedder
  /** Which canon and edition the reader reads, for passage screening. */
  scripture: ScriptureContext
  /** Seam for tests. */
  resolveVerses?: ReturnType<typeof corpusVerseResolver>
}

export async function compare(input: CompareInput): Promise<ComparisonBrief> {
  const { scope } = input
  const query = input.query?.trim() || null
  const resolveVerses = input.resolveVerses ?? corpusVerseResolver()

  // Step 2. An explicit questionId wins; otherwise the query's own words are
  // matched against curated titles, conservatively, and a miss is a miss.
  let questionId = input.questionId ?? null
  if (!questionId && query) {
    const found = await findQuestionForQuery(scope, query)
    questionId = found?.id ?? null
  }

  const curated = questionId ? await loadQuestionBrief(questionId, scope, resolveVerses) : null

  // Step 3/4. Anchor scripture comes from the question where there is one. A
  // free-text query with no curated question still gets the verses it names
  // itself, so requirement 1 holds even for an uncatalogued subject.
  const anchorCitations = curated?.anchorCitations ?? []
  const scripture = await resolveAnchorScripture(
    anchorCitations.length > 0 ? anchorCitations : citationsInQuery(query)
  )

  const positions = curated?.positions ?? []
  const analysis = analysePositions(positions)

  // Step 5. Retrieval is optional: without an embedder the brief is the
  // curated comparison alone, which is a complete and honest answer -- just a
  // narrower one. Failing the whole brief because the embedding service is
  // down would take the research surface offline for a model outage.
  let passages: ComparisonBrief['passages'] = []
  if (input.embed && query) {
    try {
      const embedding = await input.embed(query)
      passages = await searchComparableSources({
        scope,
        queryEmbedding: embedding,
        limit: input.passageLimit ?? DEFAULT_COMPARISON_LIMIT,
        scripture: input.scripture,
      })
    } catch (err) {
      // Logged, not surfaced: a reader does not need to know which internal
      // service is unavailable, and the brief says what it contains.
      console.error('[theology] passage retrieval failed; brief assembled without it', err)
    }
  }

  // Sources the brief can cite: those behind the curated holders, plus any the
  // retrieval surfaced that curation has not caught up with yet. The second
  // group is how a preacher finds out a subject is being preached on in places
  // nobody has catalogued.
  const sources = [...(curated?.sources ?? [])]
  const known = new Set(sources.map((s) => s.id))
  for (const passage of passages) {
    if (known.has(passage.sourceId)) continue
    known.add(passage.sourceId)
    sources.push({
      id: passage.sourceId,
      kind: passage.kind,
      title: passage.sourceTitle,
      author: passage.author,
      authorRole: null,
      publishedOn: null,
      sourceUrl: null,
      licenseNote: null,
      // The retrieval already filtered by band; the row itself is not carried
      // back, so the brief states the band it was reachable at rather than
      // guessing. Own-church material is marked by the retrieval.
      visibility: passage.isOwnChurch ? 'TENANT' : 'SHARED_RESEARCH',
      organisation: passage.organisationName
        ? {
            id: '',
            name: passage.organisationName,
            kind: '',
            traditionName: passage.traditionName,
            traditionFamily: null,
          }
        : null,
      isOwnChurch: passage.isOwnChurch,
    })
  }

  const sharedConvictions = curated?.sharedConvictions ?? []
  const openDisagreements = curated?.openDisagreements ?? []

  const brief: ComparisonBrief = {
    provenance: {
      question: curated?.question ?? null,
      query,
      bands: scope.bands,
      ownMaterialOnly: scope.ownMaterialOnly,
      empty: positions.length === 0 && passages.length === 0 && scripture.length === 0,
      caveats: briefCaveats({
        positions,
        analysis,
        ownMaterialOnly: scope.ownMaterialOnly,
        sourceCount: sources.length,
        hasEditorialSummary: sharedConvictions.length > 0 || openDisagreements.length > 0,
      }),
    },
    scripture,
    positions,
    passages,
    sources,
    analysis,
    sharedConvictions,
    openDisagreements,
  }

  // Step 7. Best-effort: a failed audit insert must not lose a reader their
  // brief. It is product analytics, not a consent ledger.
  if (query || questionId) {
    try {
      await recordBriefRun({ input, brief, questionId })
    } catch (err) {
      console.error('[theology] could not record brief run', err)
    }
  }

  return brief
}

/**
 * The verses a free-text query names itself, if any.
 *
 * parseCitations is the scanner the scripture guardrail uses, so a query and a
 * sermon are read for references by exactly the same rules -- including the
 * spellings ("1Co 13:4", "First Corinthians 13:4") that three earlier
 * hand-rolled regexes in this codebase disagreed about.
 */
function citationsInQuery(query: string | null): string[] {
  if (!query) return []
  return parseCitations(query).map(formatCitation)
}

async function recordBriefRun(args: {
  input: CompareInput
  brief: ComparisonBrief
  questionId: string | null
}): Promise<void> {
  const { input, brief, questionId } = args
  await prisma.comparisonBriefRun.create({
    data: {
      subjectId: input.subjectId ?? null,
      churchId: input.churchId ?? null,
      questionId,
      queryHash: hashQuery(input.query ?? questionId ?? ''),
      positionCount: brief.positions.length,
      holderCount: brief.positions.reduce((n, p) => n + p.holders.length, 0),
      sourceCount: brief.sources.length,
      traditionCount: brief.analysis.traditionsRepresented.length,
      passageCount: brief.passages.length,
      scopeBands: scopeBands(input.scope).slice(0, 80),
    },
  })
}

/**
 * Reading curated questions, positions, holders and arguments.
 *
 * Curated rather than generated, which is the design decision the whole
 * feature turns on. Asking a model to invent the landscape of views on divorce
 * and remarriage at request time produces exactly the confident, unsourced,
 * unfalsifiable answer this engine exists to replace. A position is in the
 * corpus because somebody checked that a named person holds it in a named
 * work, and the brief can therefore point a reader at the work.
 *
 * Every read here goes through visibilityWhere, derived from the same
 * ComparisonScope the vector search uses, so a question a church wrote for its
 * own people cannot be read by another tenant and a position whose only
 * holders are in out-of-scope sources comes back with no holders rather than
 * with somebody else's material.
 */
import { prisma } from '@/lib/prisma'
import { lookupVerses, PLATFORM_FALLBACK_TRANSLATION } from '@/lib/scripture/corpus'
import { normaliseCitation, formatCitation } from '@/lib/scripture/citations'
import { resolveEvidence, type VerseResolver } from '@/lib/theology/evidence'
import {
  visibilityWhere,
  sourceIsVisible,
  type ComparisonScope,
  type VisibilityBand,
} from '@/lib/theology/visibility'
import type {
  BriefHolder,
  BriefOrganisation,
  BriefPosition,
  BriefSource,
  BriefVerse,
  SourceKind,
} from '@/lib/theology/types'
import { citationsOf } from '@/lib/theology/analysis'

/** A question as the picker lists it. */
export interface QuestionSummary {
  id: string
  slug: string
  title: string
  summary: string | null
  positionCount: number
  /** True when this church wrote it, rather than the platform curating it. */
  isOwnChurch: boolean
}

/**
 * The verse resolver the engine uses in production.
 *
 * Returns corpus text and the per-row licence note, because a brief that
 * quotes a translation owes that translation its attribution and the note
 * lives on the verse row for exactly this reason.
 */
export function corpusVerseResolver(
  translation: string = PLATFORM_FALLBACK_TRANSLATION
): VerseResolver {
  return async (citations: string[]) => {
    const parsed = citations
      .map((c) => normaliseCitation(c))
      .filter((c): c is NonNullable<typeof c> => c !== null)
    if (parsed.length === 0) return new Map()

    const rows = await prisma.scriptureVerse.findMany({
      where: {
        translation,
        OR: parsed.map((c) => ({ book: c.book, chapter: c.chapter, verse: c.verse })),
      },
      select: { book: true, chapter: true, verse: true, text: true, licenseNote: true },
    })

    return new Map<string, BriefVerse>(
      rows.map((r) => {
        const citation = formatCitation(r)
        return [citation, { citation, text: r.text, translation, licenseNote: r.licenseNote }]
      })
    )
  }
}

/**
 * The questions a viewer may read, newest curation first.
 *
 * PUBLISHED only. A draft question is somebody's half-assembled survey, and
 * half a survey read as a whole one is worse than none.
 */
export async function listQuestions(
  scope: ComparisonScope,
  limit = 50
): Promise<QuestionSummary[]> {
  const rows = await prisma.theologicalQuestion.findMany({
    where: { status: 'PUBLISHED', ...visibilityWhere(scope) },
    orderBy: [{ updatedAt: 'desc' }],
    take: Math.min(Math.max(limit, 1), 200),
    select: {
      id: true,
      slug: true,
      title: true,
      summary: true,
      churchId: true,
      _count: { select: { positions: true } },
    },
  })

  return rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    title: r.title,
    summary: r.summary,
    positionCount: r._count.positions,
    isOwnChurch: r.churchId != null && scope.tenantChurchIds.includes(r.churchId),
  }))
}

/**
 * Finds the question a free-text query is asking about.
 *
 * Deliberately conservative: it matches on the question's own words, and
 * returns null rather than a best guess when nothing matches well. A brief
 * assembled against the wrong question is more misleading than no brief,
 * because every position in it will look authoritative and none of it will be
 * about what was asked.
 *
 * Postgres full-text ranking, not a vector search: a question title is a short
 * curated string, and matching "divorce and remarriage" against it is a
 * keyword problem. The vector index is for passages, which is where semantic
 * nearness earns its cost.
 */
export async function findQuestionForQuery(
  scope: ComparisonScope,
  query: string
): Promise<{ id: string; slug: string } | null> {
  const terms = query
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 2)
  if (terms.length === 0) return null

  const candidates = await prisma.theologicalQuestion.findMany({
    where: {
      status: 'PUBLISHED',
      ...visibilityWhere(scope),
      OR: terms.map((t) => ({ title: { contains: t, mode: 'insensitive' as const } })),
    },
    orderBy: [{ updatedAt: 'desc' }],
    take: 20,
    select: { id: true, slug: true, title: true },
  })
  if (candidates.length === 0) return null

  // Score by how many of the query's words the title actually contains, and
  // require more than one. A single shared word -- "marriage" in a question
  // about church discipline -- is not a match.
  const scored = candidates
    .map((c) => {
      const title = c.title.toLowerCase()
      return { c, hits: terms.filter((t) => title.includes(t)).length }
    })
    .sort((a, b) => b.hits - a.hits)

  const best = scored[0]
  if (!best || best.hits < 2) return null
  return { id: best.c.id, slug: best.c.slug }
}

function organisationOf(
  org: {
    id: string
    name: string
    kind: string
    tradition: { name: string; family: string | null } | null
  } | null
): BriefOrganisation | null {
  if (!org) return null
  return {
    id: org.id,
    name: org.name,
    kind: org.kind,
    traditionName: org.tradition?.name ?? null,
    traditionFamily: org.tradition?.family ?? null,
  }
}

/**
 * Everything curated about one question, filtered to what the viewer may read.
 *
 * The holder filter is the subtle part. A holder row points at the source that
 * evidences the attribution, and that source may be outside the viewer's
 * scope -- another church's TENANT sermon, for instance. Such a holder is
 * REMOVED from the brief rather than shown without its source, because an
 * attribution a reader cannot go and check is the thing this feature was built
 * to stop producing. The position still appears; analysis.ts reports it as a
 * position with no reachable holder, which is the honest statement.
 */
export async function loadQuestionBrief(
  questionId: string,
  scope: ComparisonScope,
  resolveVerses: VerseResolver = corpusVerseResolver()
): Promise<{
  question: { id: string; slug: string; title: string; summary: string | null }
  sharedConvictions: string[]
  openDisagreements: string[]
  anchorCitations: string[]
  positions: BriefPosition[]
  sources: BriefSource[]
} | null> {
  const question = await prisma.theologicalQuestion.findFirst({
    where: { id: questionId, status: 'PUBLISHED', ...visibilityWhere(scope) },
    select: {
      id: true,
      slug: true,
      title: true,
      summary: true,
      sharedConvictions: true,
      openDisagreements: true,
      anchorCitations: true,
      positions: {
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        select: {
          id: true,
          slug: true,
          label: true,
          claim: true,
          summary: true,
          tradition: { select: { name: true } },
          holders: {
            orderBy: [{ createdAt: 'asc' }],
            select: {
              id: true,
              holderName: true,
              holderRole: true,
              stanceNote: true,
              excerpt: true,
              excerptLocator: true,
              sourceId: true,
              organisation: {
                select: {
                  id: true,
                  name: true,
                  kind: true,
                  tradition: { select: { name: true, family: true } },
                },
              },
              source: {
                select: {
                  id: true,
                  kind: true,
                  title: true,
                  author: true,
                  authorRole: true,
                  publishedOn: true,
                  sourceUrl: true,
                  licenseNote: true,
                  visibility: true,
                  churchId: true,
                  status: true,
                  withdrawnAt: true,
                  organisation: {
                    select: {
                      id: true,
                      name: true,
                      kind: true,
                      tradition: { select: { name: true, family: true } },
                    },
                  },
                },
              },
            },
          },
          evidence: {
            orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
            select: {
              id: true,
              kind: true,
              citations: true,
              argument: true,
              holderId: true,
            },
          },
        },
      },
    },
  })
  if (!question) return null

  const sources = new Map<string, BriefSource>()
  const positions: BriefPosition[] = []

  for (const position of question.positions) {
    const holders: BriefHolder[] = []

    for (const holder of position.holders) {
      const src = holder.source
      // Checked in TypeScript as well as in the query that fetched it. The
      // rule is one function (sourceIsVisible) and this is the call that
      // applies it to a row reached through two joins, where a `where` on the
      // relation is easy to write and easy to get subtly wrong.
      const visible =
        sourceIsVisible(
          { visibility: src.visibility as VisibilityBand, churchId: src.churchId },
          scope
        ) && src.withdrawnAt === null

      if (!visible) continue

      holders.push({
        id: holder.id,
        name: holder.holderName,
        role: holder.holderRole,
        stanceNote: holder.stanceNote,
        excerpt: holder.excerpt,
        excerptLocator: holder.excerptLocator,
        sourceId: src.id,
        organisation: organisationOf(holder.organisation) ?? organisationOf(src.organisation),
      })

      if (!sources.has(src.id)) {
        sources.set(src.id, {
          id: src.id,
          kind: src.kind as SourceKind,
          title: src.title,
          author: src.author,
          authorRole: src.authorRole,
          publishedOn: src.publishedOn ? src.publishedOn.toISOString().slice(0, 10) : null,
          sourceUrl: src.sourceUrl,
          licenseNote: src.licenseNote,
          visibility: src.visibility as VisibilityBand,
          organisation: organisationOf(src.organisation),
          isOwnChurch: src.churchId != null && scope.tenantChurchIds.includes(src.churchId),
        })
      }
    }

    const reachableHolderIds = new Set(holders.map((h) => h.id))
    // An argument attributed to a holder the viewer cannot reach goes with the
    // holder. Keeping it would attribute an argument to nobody, which is how a
    // sourced claim quietly becomes an unsourced one.
    const evidenceRows = position.evidence.filter(
      (e) => e.holderId === null || reachableHolderIds.has(e.holderId)
    )

    const evidence = await resolveEvidence(
      evidenceRows.map((e) => ({
        id: e.id,
        kind: e.kind,
        citations: e.citations,
        argument: e.argument,
        holderId: e.holderId,
      })),
      resolveVerses
    )

    const built: BriefPosition = {
      id: position.id,
      slug: position.slug,
      label: position.label,
      claim: position.claim,
      summary: position.summary,
      traditionName: position.tradition?.name ?? null,
      holders,
      evidence,
      citations: [],
    }
    built.citations = citationsOf(built)
    positions.push(built)
  }

  return {
    question: {
      id: question.id,
      slug: question.slug,
      title: question.title,
      summary: question.summary,
    },
    sharedConvictions: question.sharedConvictions,
    openDisagreements: question.openDisagreements,
    anchorCitations: question.anchorCitations,
    positions,
    sources: Array.from(sources.values()),
  }
}

/**
 * The anchor passages a question turns on, from the corpus.
 *
 * Requirement 1. Resolved through the same corpus lookup the guardrail uses,
 * and a citation with no row is simply absent: a question listing a reference
 * the corpus cannot vouch for shows the ones it can rather than nothing.
 */
export async function resolveAnchorScripture(
  citations: string[],
  translation: string = PLATFORM_FALLBACK_TRANSLATION
): Promise<BriefVerse[]> {
  const parsed = citations
    .map((c) => normaliseCitation(c))
    .filter((c): c is NonNullable<typeof c> => c !== null)
  if (parsed.length === 0) return []

  const found = await lookupVerses(parsed, translation)
  const notes = await prisma.scriptureVerse.findMany({
    where: {
      translation,
      OR: parsed.map((c) => ({ book: c.book, chapter: c.chapter, verse: c.verse })),
    },
    select: { book: true, chapter: true, verse: true, licenseNote: true },
  })
  const noteFor = new Map(notes.map((n) => [formatCitation(n), n.licenseNote]))

  const out: BriefVerse[] = []
  for (const citation of parsed) {
    const key = formatCitation(citation)
    const text = found.get(key)
    if (!text) continue
    out.push({ citation: key, text, translation, licenseNote: noteFor.get(key) ?? '' })
  }
  return out
}

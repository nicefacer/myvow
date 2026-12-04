/**
 * A church curating its own research subjects.
 *
 * The comparison engine reads curated questions; this is how a congregation
 * writes one. It belongs to the church portal rather than to ChatRestore: the
 * people who know which views are really held in a fellowship, and who can
 * name the lecture or debate where somebody holds one, are that congregation's
 * elders and preachers, not a member in a chat window.
 *
 * The boundary this file exists to hold
 * =====================================
 * A church may curate ONLY its own questions -- rows carrying its churchId.
 * Platform-curated questions (churchId null) are readable by every tenant and
 * editable by none of them, because one congregation quietly rewriting the
 * shared corpus is the failure mode that would make the whole engine
 * untrustworthy. Every function here resolves the row by (id AND churchId) and
 * refuses rather than falling back to a lookup by id alone.
 *
 * The second boundary is subtler and matters just as much. A holder points at
 * the source that evidences the attribution, and `sourceId` arrives in a
 * request body. Without a check, a church could attach a holder to ANOTHER
 * congregation's TENANT source: the read path would drop it, so nothing would
 * leak into a brief -- but the write would confirm that a given source id
 * exists, which is an oracle a request body should not get. So the source is
 * checked against the curating church's own comparison scope before the holder
 * is written.
 *
 * Citations are verified as they are written, not when they are read. An
 * argument whose references the corpus cannot vouch for is still stored -- a
 * curator's reasoning survives a mistyped reference -- but
 * citationsVerifiedAt is left null and the caller is told which ones failed,
 * so the mistake is visible while the person who made it is still looking.
 */
import { prisma } from '@/lib/prisma'
import { formatCitation, normaliseCitation } from '@/lib/scripture/citations'
import { PLATFORM_FALLBACK_TRANSLATION } from '@/lib/scripture/corpus'
import {
  resolveComparisonScope,
  sourceIsVisible,
  type VisibilityBand,
} from '@/lib/theology/visibility'
import type { EvidenceKind } from '@/lib/theology/types'

/** Raised for a caller error the caller can fix. Carries its HTTP status. */
export class CurationError extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.name = 'CurationError'
    this.status = status
  }
}

/**
 * The bands a church may give its own question.
 *
 * PRIVATE is absent deliberately: a question nobody can read is not a draft,
 * it is a question in the wrong state. DRAFT status is how a half-assembled
 * survey is kept out of sight, and that is a separate axis from who may read
 * it once it is finished.
 */
export const QUESTION_BANDS: readonly VisibilityBand[] = ['TENANT', 'SHARED_RESEARCH', 'PUBLIC']

export const EVIDENCE_KINDS: readonly EvidenceKind[] = [
  'SCRIPTURE',
  'INTERPRETATION',
  'INFERENCE',
  'LEXICAL',
  'TRADITION',
]

export const MAX_TITLE = 300
export const MAX_LABEL = 200
export const MAX_SUMMARY = 4000
export const MAX_ARGUMENT = 4000
export const MAX_LIST_ENTRY = 500
/** Bounded so one question cannot crowd a brief, or a prompt, on its own. */
export const MAX_LIST_ENTRIES = 12
export const MAX_ANCHOR_CITATIONS = 40
export const MAX_CITATIONS_PER_EVIDENCE = 12

function text(raw: unknown, field: string, max: number, required = true): string {
  const value = typeof raw === 'string' ? raw.trim() : ''
  if (!value) {
    if (required) throw new CurationError(`${field} is required.`)
    return ''
  }
  if (value.length > max) {
    throw new CurationError(`${field} must be ${max} characters or fewer.`)
  }
  return value
}

function optionalText(raw: unknown, field: string, max: number): string | null {
  const value = text(raw, field, max, false)
  return value || null
}

/**
 * A short, stable, URL-safe name.
 *
 * Suffixed with a random tail for a question, because the slug column is
 * globally unique: two congregations studying divorce and remarriage must both
 * be able to call their question that.
 */
export function slugFor(input: string, suffix?: string): string {
  const base = input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
  return suffix ? `${base || 'question'}-${suffix}` : base || 'question'
}

function randomTail(): string {
  return Math.random().toString(36).slice(2, 8)
}

/** A bounded list of short editorial statements. */
function statementList(raw: unknown, field: string): string[] {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) throw new CurationError(`${field} must be a list.`)
  if (raw.length > MAX_LIST_ENTRIES) {
    throw new CurationError(`${field} may hold at most ${MAX_LIST_ENTRIES} entries.`)
  }
  const out: string[] = []
  for (const entry of raw) {
    const value = typeof entry === 'string' ? entry.trim() : ''
    if (!value) continue
    if (value.length > MAX_LIST_ENTRY) {
      throw new CurationError(`Each ${field} entry must be ${MAX_LIST_ENTRY} characters or fewer.`)
    }
    if (!out.includes(value)) out.push(value)
  }
  return out
}

export interface CitationCheck {
  /** Canonical citations the corpus holds. */
  verified: string[]
  /** Written as given, and reported back: either unparseable or not in the corpus. */
  rejected: string[]
}

/**
 * Canonicalises citations and checks them against the verse corpus.
 *
 * Returns both halves rather than throwing on a bad one. The caller decides:
 * an anchor list keeps only what verified, while an evidence row keeps the
 * argument and reports the rejects so the curator can correct the reference.
 */
export async function checkCitations(
  raw: unknown,
  field: string,
  max: number,
  translation: string = PLATFORM_FALLBACK_TRANSLATION
): Promise<CitationCheck> {
  if (raw === undefined || raw === null) return { verified: [], rejected: [] }
  if (!Array.isArray(raw)) throw new CurationError(`${field} must be a list.`)
  if (raw.length > max) {
    throw new CurationError(`${field} may hold at most ${max} citations.`)
  }

  const canonical: string[] = []
  const rejected: string[] = []
  for (const entry of raw) {
    const value = typeof entry === 'string' ? entry.trim() : ''
    if (!value) continue
    const parsed = normaliseCitation(value)
    if (!parsed) {
      if (!rejected.includes(value)) rejected.push(value)
      continue
    }
    const formatted = formatCitation(parsed)
    if (!canonical.includes(formatted)) canonical.push(formatted)
  }
  if (canonical.length === 0) return { verified: [], rejected }

  const parsedAll = canonical
    .map((c) => normaliseCitation(c))
    .filter((c): c is NonNullable<ReturnType<typeof normaliseCitation>> => c !== null)

  const rows = await prisma.scriptureVerse.findMany({
    where: {
      translation,
      OR: parsedAll.map((c) => ({ book: c.book, chapter: c.chapter, verse: c.verse })),
    },
    select: { book: true, chapter: true, verse: true },
  })
  const present = new Set(rows.map((r) => formatCitation(r)))

  const verified: string[] = []
  for (const citation of canonical) {
    if (present.has(citation)) verified.push(citation)
    else rejected.push(citation)
  }
  return { verified, rejected }
}

/** Resolves one of THIS church's questions, or refuses. */
async function ownQuestion(churchId: string, questionId: string): Promise<{ id: string }> {
  const row = await prisma.theologicalQuestion.findFirst({
    where: { id: questionId, churchId },
    select: { id: true },
  })
  if (!row) {
    // Deliberately the same message and status whether the question belongs to
    // another church or does not exist. A church has no business learning
    // which.
    throw new CurationError('That question does not belong to this church.', 404)
  }
  return row
}

/** Resolves one position of one of THIS church's questions, or refuses. */
async function ownPosition(
  churchId: string,
  positionId: string
): Promise<{ id: string; questionId: string }> {
  const row = await prisma.theologicalPosition.findFirst({
    where: { id: positionId, question: { churchId } },
    select: { id: true, questionId: true },
  })
  if (!row) throw new CurationError('That position does not belong to this church.', 404)
  return row
}

// --- Questions -------------------------------------------------------------

/**
 * An unvalidated request body.
 *
 * Every field is optional in the TYPE because a request body may genuinely
 * arrive without it; which ones are actually required is decided at runtime by
 * the validators below, which is the only place that can refuse with a message
 * a caller can act on. Declaring them required here would only move the lie to
 * the route, where a cast would hide it.
 */
export interface QuestionInput {
  title?: unknown
  summary?: unknown
  visibility?: unknown
  status?: unknown
  sharedConvictions?: unknown
  openDisagreements?: unknown
  anchorCitations?: unknown
}

function bandOf(raw: unknown): VisibilityBand {
  const value = typeof raw === 'string' ? raw : 'TENANT'
  if (!QUESTION_BANDS.includes(value as VisibilityBand)) {
    throw new CurationError(`visibility must be one of ${QUESTION_BANDS.join(', ')}.`)
  }
  return value as VisibilityBand
}

function statusOf(raw: unknown): 'DRAFT' | 'PUBLISHED' | 'RETIRED' {
  const value = typeof raw === 'string' ? raw : 'DRAFT'
  if (value !== 'DRAFT' && value !== 'PUBLISHED' && value !== 'RETIRED') {
    throw new CurationError('status must be DRAFT, PUBLISHED or RETIRED.')
  }
  return value
}

export async function createQuestion(
  churchId: string,
  input: QuestionInput,
  curatedByUserId: string
): Promise<{ questionId: string; rejectedCitations: string[] }> {
  const title = text(input.title, 'A question', MAX_TITLE)
  const anchors = await checkCitations(
    input.anchorCitations,
    'anchorCitations',
    MAX_ANCHOR_CITATIONS
  )

  const question = await prisma.theologicalQuestion.create({
    data: {
      // Suffixed, because the slug is globally unique and two congregations
      // must both be able to study divorce and remarriage.
      slug: slugFor(title, randomTail()).slice(0, 120),
      title,
      summary: optionalText(input.summary, 'The summary', MAX_SUMMARY),
      churchId,
      visibility: bandOf(input.visibility),
      // DRAFT unless the caller says otherwise: half a survey read as a whole
      // one is worse than none.
      status: statusOf(input.status),
      sharedConvictions: statementList(input.sharedConvictions, 'sharedConvictions'),
      openDisagreements: statementList(input.openDisagreements, 'openDisagreements'),
      anchorCitations: anchors.verified,
      curatedByUserId,
    },
    select: { id: true },
  })

  return { questionId: question.id, rejectedCitations: anchors.rejected }
}

export async function updateQuestion(
  churchId: string,
  questionId: string,
  input: QuestionInput,
  curatedByUserId: string
): Promise<{ rejectedCitations: string[] }> {
  await ownQuestion(churchId, questionId)

  const title = text(input.title, 'A question', MAX_TITLE)
  const anchors = await checkCitations(
    input.anchorCitations,
    'anchorCitations',
    MAX_ANCHOR_CITATIONS
  )

  await prisma.theologicalQuestion.update({
    where: { id: questionId },
    data: {
      title,
      summary: optionalText(input.summary, 'The summary', MAX_SUMMARY),
      visibility: bandOf(input.visibility),
      status: statusOf(input.status),
      sharedConvictions: statementList(input.sharedConvictions, 'sharedConvictions'),
      openDisagreements: statementList(input.openDisagreements, 'openDisagreements'),
      anchorCitations: anchors.verified,
      // Re-signed on every edit: the editorial statements are somebody's
      // judgement, and the row should name whoever stands behind them NOW.
      curatedByUserId,
    },
  })

  return { rejectedCitations: anchors.rejected }
}

export async function deleteQuestion(churchId: string, questionId: string): Promise<void> {
  await ownQuestion(churchId, questionId)
  // Positions, holders and evidence go with it by foreign key cascade.
  await prisma.theologicalQuestion.delete({ where: { id: questionId } })
}

// --- Positions -------------------------------------------------------------

/** An unvalidated request body. See QuestionInput on why nothing is required. */
export interface PositionInput {
  label?: unknown
  claim?: unknown
  summary?: unknown
  traditionId?: unknown
  sortOrder?: unknown
}

export async function createPosition(
  churchId: string,
  questionId: string,
  input: PositionInput
): Promise<{ positionId: string }> {
  await ownQuestion(churchId, questionId)

  const label = text(input.label, 'A label', MAX_LABEL)
  const claim = text(input.claim, 'The claim', MAX_SUMMARY)
  const traditionId = typeof input.traditionId === 'string' && input.traditionId ? input.traditionId : null
  if (traditionId) await assertTraditionExists(traditionId)

  const existing = await prisma.theologicalPosition.count({ where: { questionId } })

  const position = await prisma.theologicalPosition.create({
    data: {
      questionId,
      // Unique within the question only, so two questions may both have a
      // "permanence" position.
      slug: slugFor(label).slice(0, 120),
      label,
      claim,
      summary: optionalText(input.summary, 'The summary', MAX_SUMMARY),
      traditionId,
      sortOrder: Number.isInteger(input.sortOrder) ? (input.sortOrder as number) : existing,
    },
    select: { id: true },
  })
  return { positionId: position.id }
}

export async function updatePosition(
  churchId: string,
  positionId: string,
  input: PositionInput
): Promise<void> {
  await ownPosition(churchId, positionId)

  const traditionId = typeof input.traditionId === 'string' && input.traditionId ? input.traditionId : null
  if (traditionId) await assertTraditionExists(traditionId)

  await prisma.theologicalPosition.update({
    where: { id: positionId },
    data: {
      label: text(input.label, 'A label', MAX_LABEL),
      claim: text(input.claim, 'The claim', MAX_SUMMARY),
      summary: optionalText(input.summary, 'The summary', MAX_SUMMARY),
      traditionId,
      ...(Number.isInteger(input.sortOrder) ? { sortOrder: input.sortOrder as number } : {}),
    },
  })
}

export async function deletePosition(churchId: string, positionId: string): Promise<void> {
  await ownPosition(churchId, positionId)
  await prisma.theologicalPosition.delete({ where: { id: positionId } })
}

async function assertTraditionExists(traditionId: string): Promise<void> {
  const row = await prisma.theologicalTradition.findUnique({
    where: { id: traditionId },
    select: { id: true },
  })
  if (!row) throw new CurationError('That tradition does not exist.', 404)
}

// --- Holders ---------------------------------------------------------------

/** An unvalidated request body. See QuestionInput on why nothing is required. */
export interface HolderInput {
  sourceId?: unknown
  holderName?: unknown
  holderRole?: unknown
  stanceNote?: unknown
  excerpt?: unknown
  excerptLocator?: unknown
  traditionId?: unknown
}

/**
 * Attributes a position to a named person, in a named work.
 *
 * The source check is the point. `sourceId` arrives in a request body, so it
 * is resolved against the curating church's OWN comparison scope: its own
 * material, plus whatever other organisations have published for research. A
 * source outside that scope is refused with the same message as one that does
 * not exist, so the write path is not an oracle for which source ids are real.
 */
export async function createHolder(
  churchId: string,
  positionId: string,
  input: HolderInput
): Promise<{ holderId: string }> {
  await ownPosition(churchId, positionId)

  const sourceId = text(input.sourceId, 'A source', 64)
  const holderName = text(input.holderName, 'A name', MAX_LABEL)

  const source = await prisma.theologicalSource.findUnique({
    where: { id: sourceId },
    select: { id: true, visibility: true, churchId: true, organisationId: true, withdrawnAt: true },
  })

  // The curating church reads at its own scope. A church set to OWN_ONLY still
  // curates from the wider corpus: that setting governs what its MEMBERS read
  // in a brief, not what its elders may cite while building one.
  const scope = resolveComparisonScope({ signedIn: true, churchIds: [churchId] })
  const reachable =
    source !== null &&
    source.withdrawnAt === null &&
    sourceIsVisible(
      { visibility: source.visibility as VisibilityBand, churchId: source.churchId },
      scope
    )
  if (!reachable) {
    throw new CurationError('That source is not one you can cite.', 404)
  }

  const traditionId = typeof input.traditionId === 'string' && input.traditionId ? input.traditionId : null
  if (traditionId) await assertTraditionExists(traditionId)

  try {
    const holder = await prisma.positionHolder.create({
      data: {
        positionId,
        sourceId: source.id,
        holderName,
        holderRole: optionalText(input.holderRole, 'The role', MAX_LABEL),
        // Carried from the source unless the curator names another: a debate
        // has two speakers and they need not share an organisation.
        organisationId: source.organisationId,
        traditionId,
        stanceNote: optionalText(input.stanceNote, 'The stance note', 300),
        excerpt: optionalText(input.excerpt, 'The excerpt', MAX_ARGUMENT),
        excerptLocator: optionalText(input.excerptLocator, 'The locator', 80),
      },
      select: { id: true },
    })
    return { holderId: holder.id }
  } catch (err) {
    // The unique index on (positionId, sourceId, holderName) is what stops the
    // same attribution being recorded twice and counted twice in a brief.
    if (err && typeof err === 'object' && (err as { code?: string }).code === 'P2002') {
      throw new CurationError('That person is already recorded as holding this position in that work.', 409)
    }
    throw err
  }
}

export async function deleteHolder(churchId: string, holderId: string): Promise<void> {
  const row = await prisma.positionHolder.findFirst({
    where: { id: holderId, position: { question: { churchId } } },
    select: { id: true },
  })
  if (!row) throw new CurationError('That attribution does not belong to this church.', 404)
  // Evidence attributed to this holder goes with them, by cascade. An argument
  // whose author has been removed would otherwise be an unsourced claim.
  await prisma.positionHolder.delete({ where: { id: holderId } })
}

// --- Evidence --------------------------------------------------------------

/** An unvalidated request body. See QuestionInput on why nothing is required. */
export interface EvidenceInput {
  kind?: unknown
  citations?: unknown
  argument?: unknown
  holderId?: unknown
  sortOrder?: unknown
}

/**
 * Records one argument a position rests on.
 *
 * A SCRIPTURE row is refused unless at least one citation verifies, because
 * its content IS the verse: a SCRIPTURE row with nothing verified would be
 * stored and then silently dropped at read time, which looks to a curator like
 * the save failing at random. Better to refuse it here, with the reason.
 *
 * Every other kind keeps its argument even when a reference is wrong, and the
 * rejected references come back so the curator can fix them while they are
 * still looking at the form.
 */
export async function createEvidence(
  churchId: string,
  positionId: string,
  input: EvidenceInput
): Promise<{ evidenceId: string; rejectedCitations: string[] }> {
  await ownPosition(churchId, positionId)

  const kind = typeof input.kind === 'string' ? input.kind : ''
  if (!EVIDENCE_KINDS.includes(kind as EvidenceKind)) {
    throw new CurationError(`kind must be one of ${EVIDENCE_KINDS.join(', ')}.`)
  }

  const checked = await checkCitations(
    input.citations,
    'citations',
    MAX_CITATIONS_PER_EVIDENCE
  )

  if (kind === 'SCRIPTURE' && checked.verified.length === 0) {
    throw new CurationError(
      checked.rejected.length > 0
        ? `A scripture entry needs a reference the corpus holds. Not found: ${checked.rejected.join(', ')}.`
        : 'A scripture entry needs at least one verse reference.'
    )
  }

  // A SCRIPTURE row's text is the verse, served from the corpus at read time,
  // so no argument is stored for one. Storing a curator's wording would put a
  // retyped verse one bug away from a reader.
  const argument = kind === 'SCRIPTURE' ? '' : text(input.argument, 'The argument', MAX_ARGUMENT)

  let holderId: string | null = null
  if (typeof input.holderId === 'string' && input.holderId) {
    const holder = await prisma.positionHolder.findFirst({
      where: { id: input.holderId, positionId },
      select: { id: true },
    })
    // Scoped to THIS position: an argument attributed to a holder of a
    // different position would be attributed to somebody who never made it.
    if (!holder) throw new CurationError('That attribution is not on this position.', 404)
    holderId = holder.id
  }

  const existing = await prisma.positionEvidence.count({ where: { positionId } })

  const evidence = await prisma.positionEvidence.create({
    data: {
      positionId,
      holderId,
      kind: kind as EvidenceKind,
      citations: checked.verified,
      argument,
      // Set only when everything the curator typed verified. A partial pass
      // leaves it null, which is how a brief knows not to claim the row's
      // references were all checked.
      citationsVerifiedAt: checked.rejected.length === 0 && checked.verified.length > 0 ? new Date() : null,
      sortOrder: Number.isInteger(input.sortOrder) ? (input.sortOrder as number) : existing,
    },
    select: { id: true },
  })

  return { evidenceId: evidence.id, rejectedCitations: checked.rejected }
}

export async function deleteEvidence(churchId: string, evidenceId: string): Promise<void> {
  const row = await prisma.positionEvidence.findFirst({
    where: { id: evidenceId, position: { question: { churchId } } },
    select: { id: true },
  })
  if (!row) throw new CurationError('That argument does not belong to this church.', 404)
  await prisma.positionEvidence.delete({ where: { id: evidenceId } })
}

// --- Reading, for the curation screen --------------------------------------

/**
 * This church's own questions, including drafts.
 *
 * Drafts are deliberately included here and nowhere else: the curation screen
 * is the one place a half-assembled survey should be visible, because it is
 * the place somebody is assembling it.
 */
export async function listChurchQuestions(churchId: string) {
  const rows = await prisma.theologicalQuestion.findMany({
    where: { churchId },
    orderBy: [{ updatedAt: 'desc' }],
    take: 200,
    select: {
      id: true,
      slug: true,
      title: true,
      summary: true,
      visibility: true,
      status: true,
      anchorCitations: true,
      sharedConvictions: true,
      openDisagreements: true,
      updatedAt: true,
      _count: { select: { positions: true } },
    },
  })
  return rows.map((r) => ({
    ...r,
    updatedAt: r.updatedAt.toISOString(),
    positionCount: r._count.positions,
    _count: undefined,
  }))
}

/** One of this church's questions, with everything hanging off it. */
export async function readChurchQuestion(churchId: string, questionId: string) {
  const row = await prisma.theologicalQuestion.findFirst({
    where: { id: questionId, churchId },
    select: {
      id: true,
      slug: true,
      title: true,
      summary: true,
      visibility: true,
      status: true,
      anchorCitations: true,
      sharedConvictions: true,
      openDisagreements: true,
      positions: {
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        select: {
          id: true,
          slug: true,
          label: true,
          claim: true,
          summary: true,
          sortOrder: true,
          tradition: { select: { id: true, name: true } },
          holders: {
            orderBy: [{ createdAt: 'asc' }],
            select: {
              id: true,
              holderName: true,
              holderRole: true,
              stanceNote: true,
              excerpt: true,
              excerptLocator: true,
              source: { select: { id: true, title: true, author: true, kind: true } },
            },
          },
          evidence: {
            orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
            select: {
              id: true,
              kind: true,
              citations: true,
              argument: true,
              citationsVerifiedAt: true,
              holderId: true,
            },
          },
        },
      },
    },
  })
  if (!row) return null

  return {
    ...row,
    positions: row.positions.map((p) => ({
      ...p,
      evidence: p.evidence.map((e) => ({
        ...e,
        citationsVerifiedAt: e.citationsVerifiedAt ? e.citationsVerifiedAt.toISOString() : null,
      })),
    })),
  }
}

/**
 * The sources this church may attribute a position to, for the holder picker.
 *
 * Its own material plus what other organisations have published for research,
 * resolved through the same scope the brief uses, so the picker can never
 * offer something the resulting attribution would be dropped for.
 */
export async function citableSources(churchId: string, limit = 200) {
  const scope = resolveComparisonScope({ signedIn: true, churchIds: [churchId] })
  const rows = await prisma.theologicalSource.findMany({
    where: {
      withdrawnAt: null,
      OR: [
        { visibility: 'TENANT', churchId: { in: scope.tenantChurchIds } },
        { visibility: 'SHARED_RESEARCH' },
        { visibility: 'PUBLIC' },
      ],
    },
    orderBy: [{ updatedAt: 'desc' }],
    take: Math.min(Math.max(limit, 1), 500),
    select: {
      id: true,
      title: true,
      author: true,
      kind: true,
      visibility: true,
      churchId: true,
      organisation: { select: { name: true } },
    },
  })
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    author: r.author,
    kind: r.kind,
    organisationName: r.organisation?.name ?? null,
    isOwnChurch: r.churchId === churchId,
  }))
}

/** The traditions a position or holder may be labelled with. */
export async function listTraditions() {
  return prisma.theologicalTradition.findMany({
    orderBy: [{ family: 'asc' }, { name: 'asc' }],
    select: { id: true, name: true, family: true },
  })
}

/**
 * The human stage this pipeline has and the sermon pipeline does not.
 *
 * Material arriving from outside the platform is read by a person before a
 * line of it is processed. Three reasons, in order of how much they cost if
 * skipped:
 *
 *   1. Rights. A grant is a claim, and the commonest failure in an archive is
 *      an honest one: a congregation that believes it holds a visiting
 *      preacher's sermon because it owns the tape. Reading the grant beside
 *      the material is the only way to catch it, and after indexing is too
 *      late.
 *   2. Attribution. "Identify the author" means a person, not a field with
 *      text in it. "Brother Smith" is not an identification, and a corpus
 *      that quotes it as one is making a claim about somebody it cannot name.
 *   3. Cost. Transcription is paid for per recording. Reviewing first means
 *      nothing unusable is ever transcribed.
 *
 * Accepting a resource is therefore the act that spends money and makes
 * material citable, and it is a decision a named staff member takes. What they
 * write is shown to the contributor verbatim.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import type { ResourceJobKind, ResourceStatus } from '@prisma/client'
import { advanceResource } from '@/lib/knowledge/timeline'
import { firstStageFor } from '@/lib/knowledge/resource-status'

export interface SubmitResult {
  ok: boolean
  reason?: 'NOT_YOURS' | 'WRONG_STATUS' | 'NOT_VERIFIED' | 'NO_GRANT' | 'NO_AUTHOR'
}

/**
 * The contributor submits a draft for review.
 *
 * Re-checks the two preconditions createResource enforced, because a draft can
 * be edited after it is created and the checks must hold at the moment it
 * enters the queue rather than at the moment it was first written.
 */
export async function submitForReview(input: {
  resourceId: string
  contributorId: string
  userId: string
}): Promise<SubmitResult> {
  const resource = await prisma.knowledgeResource.findFirst({
    where: { id: input.resourceId, contributorId: input.contributorId },
    select: {
      id: true,
      status: true,
      contributor: { select: { status: true } },
      grants: { where: { supersededAt: null }, select: { id: true } },
      authorships: { select: { id: true } },
    },
  })
  if (!resource) return { ok: false, reason: 'NOT_YOURS' }
  if (resource.contributor.status !== 'VERIFIED') return { ok: false, reason: 'NOT_VERIFIED' }
  if (resource.status !== 'DRAFT' && resource.status !== 'NEEDS_CHANGES') {
    return { ok: false, reason: 'WRONG_STATUS' }
  }
  if (resource.grants.length === 0) return { ok: false, reason: 'NO_GRANT' }
  if (resource.authorships.length === 0) return { ok: false, reason: 'NO_AUTHOR' }

  const moved = await advanceResource({
    resourceId: resource.id,
    to: 'SUBMITTED',
    actor: 'CONTRIBUTOR',
    actorUserId: input.userId,
    expect: resource.status,
  })
  return moved.ok ? { ok: true } : { ok: false, reason: 'WRONG_STATUS' }
}

/** Staff claim a submission. Visible to the contributor as "under review". */
export async function claimForReview(input: {
  resourceId: string
  staffUserId: string
}): Promise<boolean> {
  const moved = await advanceResource({
    resourceId: input.resourceId,
    to: 'UNDER_REVIEW',
    actor: 'STAFF',
    actorUserId: input.staffUserId,
    expect: 'SUBMITTED',
    data: { reviewedByUserId: input.staffUserId },
  })
  return moved.ok
}

export type ReviewDecision = 'ACCEPT' | 'NEEDS_CHANGES' | 'REJECT'

export type DecideResult =
  | { ok: true; status: ResourceStatus; queuedJob: ResourceJobKind | null }
  | { ok: false; reason: 'UNKNOWN' | 'WRONG_STATUS' | 'NEEDS_NOTE' }

/**
 * Records the reviewer's decision and, on acceptance, queues the work.
 *
 * NEEDS_CHANGES and REJECT both require a note. A refusal with no reason is
 * the worst outcome available here: the contributor has handed over something
 * they value, and "no" with no explanation reads as a judgement on the
 * material and sometimes on them. ACCEPT does not require one, because the
 * acceptance itself is the message.
 *
 * On acceptance the resource moves to its first machine stage and a job is
 * queued for it: audio transcribes, text goes straight to embedding. Queued
 * after the status move rather than before, so a job never exists for a
 * resource that did not move.
 */
export async function decideReview(input: {
  resourceId: string
  staffUserId: string
  decision: ReviewDecision
  note?: string | null
}): Promise<DecideResult> {
  const note = input.note?.trim() || null
  if ((input.decision === 'NEEDS_CHANGES' || input.decision === 'REJECT') && !note) {
    return { ok: false, reason: 'NEEDS_NOTE' }
  }

  const resource = await prisma.knowledgeResource.findUnique({
    where: { id: input.resourceId },
    select: { id: true, status: true, sourceType: true },
  })
  if (!resource) return { ok: false, reason: 'UNKNOWN' }
  if (resource.status !== 'SUBMITTED' && resource.status !== 'UNDER_REVIEW') {
    return { ok: false, reason: 'WRONG_STATUS' }
  }

  if (input.decision !== 'ACCEPT') {
    const to: ResourceStatus = input.decision === 'REJECT' ? 'REJECTED' : 'NEEDS_CHANGES'
    const moved = await advanceResource({
      resourceId: resource.id,
      to,
      actor: 'STAFF',
      actorUserId: input.staffUserId,
      note,
      expect: resource.status,
      data: { reviewedByUserId: input.staffUserId, reviewedAt: new Date(), reviewNote: note },
    })
    return moved.ok ? { ok: true, status: to, queuedJob: null } : { ok: false, reason: 'WRONG_STATUS' }
  }

  const accepted = await advanceResource({
    resourceId: resource.id,
    to: 'ACCEPTED',
    actor: 'STAFF',
    actorUserId: input.staffUserId,
    note,
    expect: resource.status,
    data: { reviewedByUserId: input.staffUserId, reviewedAt: new Date(), reviewNote: note },
  })
  if (!accepted.ok) return { ok: false, reason: 'WRONG_STATUS' }

  const stage = firstStageFor(resource.sourceType)
  // Every stage now has a job behind it: audio transcribes, a document is
  // read, pasted text goes straight to embedding. This mapping was written
  // with EXTRACTING deliberately returning null while documents were refused;
  // it is a total mapping now, and the exhaustive switch is what will fail
  // loudly if a fourth source type ever arrives without one.
  const kind: ResourceJobKind =
    stage === 'TRANSCRIBING' ? 'TRANSCRIBE' : stage === 'EXTRACTING' ? 'EXTRACT' : 'EMBED'

  const moved = await advanceResource({
    resourceId: resource.id,
    to: stage,
    actor: 'SYSTEM',
    expect: 'ACCEPTED',
  })
  if (!moved.ok) return { ok: true, status: 'ACCEPTED', queuedJob: null }

  await prisma.resourceJob.create({ data: { resourceId: resource.id, kind } })
  return { ok: true, status: stage, queuedJob: kind }
}

export interface ReviewQueueRow {
  resourceId: string
  title: string
  contributorName: string
  contributorKind: string
  contributorStatus: string
  denominationName: string
  resourceType: string
  sourceType: string
  status: ResourceStatus
  authorNames: string[]
  submittedAt: Date | null
  grant: {
    licenseKind: string
    rightsBasis: string
    grantedByName: string
    grantedByTitle: string | null
    allowModelTraining: boolean
    allowCommercialUse: boolean
    attributionText: string
  } | null
}

/**
 * The review queue, oldest submission first.
 *
 * The grant is included in the list rather than behind a click, because the
 * grant is what the reviewer is reviewing. A queue that showed titles and
 * contributors would invite a decision made on the title.
 */
export async function reviewQueue(opts: { limit?: number } = {}): Promise<ReviewQueueRow[]> {
  const rows = await prisma.knowledgeResource.findMany({
    where: { status: { in: ['SUBMITTED', 'UNDER_REVIEW'] } },
    orderBy: { updatedAt: 'asc' },
    take: Math.min(opts.limit ?? 50, 200),
    select: {
      id: true,
      title: true,
      resourceType: true,
      sourceType: true,
      status: true,
      updatedAt: true,
      contributor: { select: { displayName: true, kind: true, status: true } },
      denomination: { select: { name: true } },
      authorships: {
        orderBy: { ordinal: 'asc' },
        select: { author: { select: { displayName: true } } },
      },
      grants: {
        where: { supersededAt: null },
        select: {
          licenseKind: true,
          rightsBasis: true,
          grantedByName: true,
          grantedByTitle: true,
          allowModelTraining: true,
          allowCommercialUse: true,
          attributionText: true,
        },
      },
    },
  })

  return rows.map((row) => ({
    resourceId: row.id,
    title: row.title,
    contributorName: row.contributor.displayName,
    contributorKind: row.contributor.kind,
    contributorStatus: row.contributor.status,
    denominationName: row.denomination.name,
    resourceType: row.resourceType,
    sourceType: row.sourceType,
    status: row.status,
    authorNames: row.authorships.map((a) => a.author.displayName),
    submittedAt: row.updatedAt,
    grant: row.grants[0] ?? null,
  }))
}

/**
 * Verifies, suspends or refuses a contributor.
 *
 * Verification is what unlocks submission, so it is a deliberate act with a
 * note attached. Suspension keeps everything the contributor has -- their
 * material stops being served because searchKnowledge requires a VERIFIED
 * contributor, and starts again if the suspension is lifted -- which is what a
 * rights dispute actually needs: stop serving without destroying.
 */
export async function setContributorStatus(input: {
  contributorId: string
  status: 'VERIFIED' | 'SUSPENDED' | 'PENDING' | 'WITHDRAWN'
  staffUserId: string
  note?: string | null
}): Promise<boolean> {
  const note = input.note?.trim() || null
  if (input.status !== 'VERIFIED' && !note) return false
  const updated = await prisma.knowledgeContributor.updateMany({
    where: { id: input.contributorId },
    data: {
      status: input.status,
      statusNote: note,
      verifiedAt: input.status === 'VERIFIED' ? new Date() : null,
      verifiedByUserId: input.staffUserId,
    },
  })
  return updated.count > 0
}

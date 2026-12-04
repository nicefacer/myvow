/**
 * Withdrawing a grant, sweeping expired ones, and working the review queue.
 *
 * The three operations that make the two indexing gates mean something. A
 * grant that expires while its passages stay searchable is the failure this
 * file exists to prevent: the gate would be enforced for new passages and
 * quietly ignored for every one already written.
 *
 * Purging goes through takedownSermon rather than deleting rows here. That
 * path already removes the passages, the embeddings, the extracted text and
 * the stored file, and keeps the tombstone -- which sermon, whose library,
 * when, why, who asked. Reimplementing it would be a second answer to "what
 * does removal mean", and the two would drift.
 *
 * Named submission-review rather than review because the contributed-material
 * pipeline on main owns review.ts: that file is the human reading stage for
 * material arriving from outside the platform, and this one is the grant and
 * queue machinery behind the submission gates. Both export a ReviewDecision,
 * with different values, so they could not share a module.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import { takedownSermon } from '@/lib/sermons/takedown'
import { type BlobPort } from '@/lib/storage/blob'

export type ReviewDecision = 'APPROVED' | 'REJECTED' | 'CHANGES_REQUESTED'

/**
 * Whether a new upload waits for a reviewer, decided by who is uploading.
 *
 * CHURCH uploads are approved on arrival. A congregation uploading its own
 * preaching is the one path where the uploader IS the rights holder of the
 * material: it is their pulpit, their preacher, and under the per-library
 * boundary it never leaves the congregation that heard it preached. Queueing
 * it would put a MyVow administrator between a church and its own sermons
 * every week, which is a real cost paid for a risk that is largely absent --
 * and it was the behaviour churches already had.
 *
 * INSTITUTION and INDIVIDUAL uploads wait. These are the paths where the
 * copyright assertion is least verifiable: a seminary uploading a faculty
 * lecture may hold the rights, and a person uploading a book they bought does
 * not, and nothing in the upload distinguishes them. Open question 1 in
 * docs/superpowers/plans/2026-11-14-multi-tradition-knowledge-platform.md is
 * about exactly this, and review is the part of the answer that does not need
 * counsel first.
 *
 * What review does NOT do, in either case, is move responsibility. The terms
 * say so in those words, and auto-approving a church changes nothing about
 * who carries a copyright claim: the uploader does.
 */
export function initialReviewStatus(
  ownerKind: 'CHURCH' | 'INSTITUTION' | 'INDIVIDUAL'
): 'APPROVED' | 'PENDING_REVIEW' {
  return ownerKind === 'CHURCH' ? 'APPROVED' : 'PENDING_REVIEW'
}

/**
 * Withdraws a grant and removes everything derived from the document.
 *
 * The grant row SURVIVES, deliberately, as the sermon attestation survives a
 * takedown: it is the evidence of who authorised what, which is exactly what
 * is needed after a removal rather than before it.
 */
export async function withdrawRightsGrant(input: {
  documentId: string
  reason: string
  requester: string
  blob: BlobPort
}): Promise<void> {
  const grant = await prisma.documentRightsGrant.findUnique({
    where: { documentId: input.documentId },
    select: { id: true, withdrawnAt: true },
  })
  if (!grant) throw new Error('That document has no rights grant to withdraw.')

  if (!grant.withdrawnAt) {
    await prisma.documentRightsGrant.update({
      where: { id: grant.id },
      data: { withdrawnAt: new Date(), withdrawnReason: input.reason.slice(0, 500) },
    })
  }

  // Marked first, so nothing can be indexed between the two steps, then
  // purged. Running on an already-withdrawn grant is deliberate: it is how a
  // purge that failed halfway is finished.
  await takedownSermon({
    sermonId: input.documentId,
    reason: input.reason,
    requester: input.requester,
    blob: input.blob,
  })
}

/**
 * Purges documents whose grant has expired or been withdrawn but which still
 * hold passages.
 *
 * Run from the cron beside the other sweeps. Expiry is a date passing, not an
 * event anybody fires, so without this a grant would lapse and its passages
 * would stay searchable until somebody noticed.
 */
export async function sweepLapsedGrants(input: {
  blob: BlobPort
  max?: number
}): Promise<{ purged: number; failed: number }> {
  const lapsed = await prisma.documentRightsGrant.findMany({
    where: {
      OR: [{ withdrawnAt: { not: null } }, { expiresAt: { lte: new Date() } }],
      // Only documents that still have something to remove. A document purged
      // on a previous sweep is left alone rather than taken down twice.
      document: { status: { not: 'TAKEN_DOWN' } },
    },
    select: { documentId: true, withdrawnAt: true, expiresAt: true },
    take: input.max ?? 50,
  })

  let purged = 0
  let failed = 0
  for (const grant of lapsed) {
    try {
      await withdrawRightsGrant({
        documentId: grant.documentId,
        reason: grant.withdrawnAt ? 'Rights grant withdrawn.' : 'Rights grant expired.',
        requester: 'system:rights-sweep',
        blob: input.blob,
      })
      purged += 1
    } catch (err) {
      // Logged by failure shape only: a rights error must not put a document
      // title or an uploader into the logs.
      console.error('[rights] sweep could not purge a document', err instanceof Error ? err.name : typeof err)
      failed += 1
    }
  }
  return { purged, failed }
}

/**
 * Records a reviewer's decision.
 *
 * A rejection must carry a reason. The database enforces it too, but the
 * message here is the one a reviewer reads, and "reason required" is more
 * useful than a constraint violation.
 */
/**
 * Raised when the reviewer's own input is wrong, as against the operation
 * failing.
 *
 * A distinct type rather than a plain Error so a caller can tell the two apart
 * without reading the message. Matching on text looked equivalent and was not:
 * Prisma puts a listing of the surrounding source into its own error messages,
 * so the excerpt of this very check -- "needs a reason" and all -- appeared
 * inside the message for an unrelated database failure, and a route keyed on
 * those words reported a server fault as the reviewer's mistake.
 */
export class ReviewDecisionError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ReviewDecisionError'
  }
}

export async function recordReviewDecision(input: {
  documentId: string
  decision: ReviewDecision
  reviewerUserId: string
  note?: string | null
}): Promise<void> {
  const note = input.note?.trim() || null
  if (input.decision !== 'APPROVED' && !note) {
    throw new ReviewDecisionError(
      'Rejecting or returning a document needs a reason the uploader can act on.'
    )
  }

  await prisma.knowledgeDocument.update({
    where: { id: input.documentId },
    data: {
      reviewStatus: input.decision,
      reviewedByUserId: input.reviewerUserId,
      reviewedAt: new Date(),
      reviewNote: note?.slice(0, 500) ?? null,
    },
  })
}

/** What a reviewer needs to see, for one owner's queue. */
export async function pendingReviewQueue(input: { ownerId?: string; max?: number }) {
  return prisma.knowledgeDocument.findMany({
    where: {
      reviewStatus: 'PENDING_REVIEW',
      ...(input.ownerId ? { ownerId: input.ownerId } : {}),
    },
    orderBy: { createdAt: 'asc' },
    take: input.max ?? 50,
    select: {
      id: true,
      title: true,
      author: true,
      kind: true,
      sourceType: true,
      createdAt: true,
      owner: { select: { id: true, kind: true, displayName: true } },
      // The reviewer sees exactly what the uploader accepted, and when. That
      // is the evidence the decision is being made against.
      rightsGrant: {
        select: {
          rightsHolder: true,
          permittedUses: true,
          aiProcessingPermitted: true,
          expiresAt: true,
          termsVersion: true,
          agreedAt: true,
          grantedByUserId: true,
        },
      },
    },
  })
}

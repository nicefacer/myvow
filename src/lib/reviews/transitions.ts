import { type ReviewStatus } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { assertTransition } from '@/lib/reviews/status'

/**
 * Moving a case through the queue, once, by one person.
 *
 * Three layers now stand between a caller and the `human_reviews` table, and
 * each refuses something the others cannot see:
 *
 *  - the CHECK constraint in 20260914000000_review_status refuses a row whose
 *    columns contradict its own state. It looks at one row and nothing else, so
 *    it cannot tell an answer from an un-answer: cancelling a completed case is
 *    admitted the moment the caller also nulls `completedAt`;
 *  - `@/lib/reviews/status` holds which state may follow which. It is a pure
 *    table and knows nothing about rows, so on its own it constrains nothing
 *    that a script or a second endpoint actually does;
 *  - this module is where the two meet, and it is the only place in the
 *    application that writes `status`.
 *
 * The write itself is one statement, and the state the caller believed the row
 * was in goes into its `where`. Reading the status, deciding, and then updating
 * by id is two statements with a gap in between, and that gap is exactly long
 * enough for two reviewers pressing "claim" to both come away believing they
 * own a member's case -- which means one of them answers it and the other
 * writes over the answer. Postgres serialises the two UPDATEs on the row lock
 * and re-checks the `where` afterwards, so the second one matches nothing and
 * is told so, which is the outcome the queue needs.
 */

/**
 * The ceiling on a reviewer's written answer.
 *
 * `reviewerFeedback` is untyped text in the schema with no length of its own,
 * and it is free text written by one person and read by another -- the same
 * reason the member's own note is bounded at the other end. Generous, because
 * this is a clinical answer and not a form field, but not unbounded: an
 * endpoint that will accept a megabyte accepts a megabyte from anybody who
 * gets hold of a staff session.
 */
export const FEEDBACK_MAX_LENGTH = 10_000

/** What a caller is told a moved row now looks like. Never any identity. */
export interface ReviewState {
  id: string
  status: ReviewStatus
  reviewerId: string | null
  claimedAt: Date | null
  completedAt: Date | null
}

export type TransitionResult =
  | { ok: true; review: ReviewState }
  /** No review by that id. */
  | { ok: false; reason: 'NOT_FOUND' }
  /** The transition table forbids it; `message` names both states. */
  | { ok: false; reason: 'ILLEGAL'; message: string }
  /** A different reviewer holds the claim, so this is not the caller's to answer. */
  | { ok: false; reason: 'HELD_BY_ANOTHER'; heldBy: string | null }
  /** Legal when it was read, gone by the time the UPDATE landed. */
  | { ok: false; reason: 'LOST_RACE'; status: ReviewStatus | null }

const STATE_COLUMNS = {
  id: true,
  status: true,
  reviewerId: true,
  claimedAt: true,
  completedAt: true,
} as const

/**
 * `assertTransition` turned into a value, because a refused transition is an
 * ordinary answer here -- a reviewer clicked a stale button -- and not an
 * exception the route should have to catch. Branched on `name` rather than
 * `instanceof` for the reason src/lib/baa.ts gives: a bundler can leave the
 * route and this module holding separate copies of the class, and `name`
 * survives that.
 */
function refusedTransition(
  from: ReviewStatus,
  to: ReviewStatus
): { ok: false; reason: 'ILLEGAL'; message: string } | null {
  try {
    assertTransition(from, to)
    return null
  } catch (error) {
    if ((error as Error)?.name === 'InvalidReviewTransitionError') {
      return { ok: false, reason: 'ILLEGAL', message: (error as Error).message }
    }
    throw error
  }
}

/**
 * Read only after a write missed, so the caller can be told what the case
 * became rather than merely that they failed. It can have moved again since,
 * which is why this is reported as the state now and not as the state that beat
 * them.
 */
async function statusNow(reviewId: string): Promise<ReviewStatus | null> {
  const row = await prisma.humanReview.findUnique({
    where: { id: reviewId },
    select: { status: true },
  })
  return row?.status ?? null
}

/**
 * A reviewer takes a waiting case.
 *
 * PENDING is the only state CLAIMED may follow, so an already-claimed,
 * completed or cancelled case is refused by the table above rather than
 * silently re-stamped -- and re-stamping is the realistic damage, because a
 * completed row already carries a reviewer and a claim time and would satisfy
 * the CHECK perfectly while erasing who answered it.
 */
export async function claimReview(input: {
  reviewId: string
  reviewerId: string
}): Promise<TransitionResult> {
  const current = await prisma.humanReview.findUnique({
    where: { id: input.reviewId },
    select: STATE_COLUMNS,
  })
  if (!current) return { ok: false, reason: 'NOT_FOUND' }

  const refused = refusedTransition(current.status, 'CLAIMED')
  if (refused) return refused

  const claimedAt = new Date()

  const moved = await prisma.humanReview.updateMany({
    // `status` here, not just `id`. This is the whole of the concurrency
    // guarantee: the second of two simultaneous claims finds the row no longer
    // PENDING and matches zero rows.
    where: { id: input.reviewId, status: current.status },
    data: { status: 'CLAIMED', claimedAt, reviewerId: input.reviewerId },
  })
  if (moved.count === 0) {
    return { ok: false, reason: 'LOST_RACE', status: await statusNow(input.reviewId) }
  }

  // Composed from what was just written rather than read back. A re-read would
  // be a third statement whose answer could already be stale, and it would
  // report someone else's later change as though it were the result of this
  // claim.
  return {
    ok: true,
    review: {
      id: current.id,
      status: 'CLAIMED',
      reviewerId: input.reviewerId,
      claimedAt,
      completedAt: null,
    },
  }
}

/**
 * The reviewer holding a case writes the answer and closes it.
 *
 * Neither `reviewerId` nor `claimedAt` is written. The endpoint this replaces
 * stamped both on every completion, which was harmless only while nothing could
 * claim: with claiming in place, a case taken on Monday and answered on Friday
 * would come out of it claimed on Friday by whoever pressed the button, and who
 * actually held the member's case for four days would be gone from the record.
 *
 * Only the holder may complete. `HumanReview` has one reviewer column, so an
 * answer written by anybody else is filed under the holder's name with no
 * second column to correct it, and a false clinical record is worse than a
 * stuck one -- a stuck case is still visible in the CLAIMED list. See the note
 * on releasing a claim in the task report: until a release exists, a claim its
 * holder abandons needs an operator to move it.
 */
export async function completeReview(input: {
  reviewId: string
  reviewerId: string
  feedback: string
}): Promise<TransitionResult> {
  const current = await prisma.humanReview.findUnique({
    where: { id: input.reviewId },
    select: STATE_COLUMNS,
  })
  if (!current) return { ok: false, reason: 'NOT_FOUND' }

  // CLAIMED is the only state COMPLETED may follow, which is what stops a case
  // going from asked straight to answered without anybody having read it.
  const refused = refusedTransition(current.status, 'COMPLETED')
  if (refused) return refused

  if (current.reviewerId !== input.reviewerId) {
    return { ok: false, reason: 'HELD_BY_ANOTHER', heldBy: current.reviewerId }
  }

  const completedAt = new Date()

  const moved = await prisma.humanReview.updateMany({
    // The holder is pinned alongside the status: a completion that raced a
    // cancellation, or one that raced a change of hands, matches nothing rather
    // than landing on top of it.
    where: { id: input.reviewId, status: current.status, reviewerId: input.reviewerId },
    data: { status: 'COMPLETED', completedAt, reviewerFeedback: input.feedback },
  })
  if (moved.count === 0) {
    return { ok: false, reason: 'LOST_RACE', status: await statusNow(input.reviewId) }
  }

  return {
    ok: true,
    review: {
      id: current.id,
      status: 'COMPLETED',
      reviewerId: current.reviewerId,
      claimedAt: current.claimedAt,
      completedAt,
    },
  }
}

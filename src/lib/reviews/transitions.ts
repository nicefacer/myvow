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
 *    application that *changes* `status`. It is not the only place that writes
 *    it: request-review/route.ts and scripts/seed-admin-data.ts both set it on
 *    create, which is the row's first state rather than a move between two.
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

/**
 * The ceiling on why a case was withdrawn.
 *
 * Shorter than a reviewer's answer on purpose. This is a line of context for
 * whoever reads the audit trail later -- "member called and said they had
 * reconciled", "superseded by case X" -- and not a clinical note. Anything that
 * needs ten thousand characters is a note about the case, and a cancellation is
 * not where a case note belongs.
 */
export const CANCEL_REASON_MAX_LENGTH = 1_000

/**
 * What a caller is told a moved row now looks like.
 *
 * Never the member's identity: every field here names the row or a member of
 * staff. `reviewerId` is a staff user id, and every caller of these endpoints is
 * already staff -- it is here so a supervisor can see who holds a case without
 * going to the database.
 */
export interface ReviewState {
  id: string
  status: ReviewStatus
  reviewerId: string | null
  claimedAt: Date | null
  completedAt: Date | null
  cancelledAt: Date | null
}

export type TransitionResult =
  | { ok: true; review: ReviewState }
  /** No review by that id. */
  | { ok: false; reason: 'NOT_FOUND' }
  /** The transition table forbids it; `message` names both states. */
  | { ok: false; reason: 'ILLEGAL'; message: string }
  /** A different reviewer holds the claim, so this is not the caller's to answer. */
  | { ok: false; reason: 'HELD_BY_ANOTHER'; heldBy: string | null }
  /**
   * The queue permits this move but not from this caller -- a member withdrawing
   * a case a reviewer has already opened. Separate from ILLEGAL because the
   * transition itself is legal and staff may make it; what is refused is who is
   * asking.
   */
  | { ok: false; reason: 'FORBIDDEN_FOR_ACTOR'; message: string }
  /** Legal when it was read, gone by the time the UPDATE landed. */
  | { ok: false; reason: 'LOST_RACE'; status: ReviewStatus | null }

const STATE_COLUMNS = {
  id: true,
  status: true,
  reviewerId: true,
  claimedAt: true,
  completedAt: true,
  cancelledAt: true,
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
      cancelledAt: null,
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
 * stuck one -- a stuck case is still visible in the CLAIMED list. A claim its
 * holder has abandoned is moved by `releaseReview` below, which is gated on a
 * supervisor rather than on the holder for exactly that reason.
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
      cancelledAt: null,
    },
  }
}

/**
 * Who is withdrawing a case, and therefore what they are allowed to withdraw.
 *
 * Two callers reach `cancelReview` and they are not interchangeable. A member
 * withdrawing their own request is saying "I no longer need this". A staff
 * member cancelling is saying "this queue entry should not be worked", which is
 * a decision about somebody else's case and carries the further reach that goes
 * with it.
 */
export type CancelActor =
  | { kind: 'STAFF'; staffUserId: string }
  | { kind: 'MEMBER'; userId: string }

/**
 * A case leaves the queue without anybody pretending to have answered it.
 *
 * Before this existed, CANCELLED was reachable from nowhere and staff closing a
 * superseded case had two options: leave it to age, breaching its SLA and
 * inflating every count of outstanding work, or *complete* it -- which files an
 * invented `reviewerFeedback` under a named reviewer and is indistinguishable
 * afterwards from a real answer. That is precisely the misattribution
 * `completeReview`'s holder check exists to prevent, arrived at from the other
 * side.
 *
 * At the member's end the missing route was worse than untidy: a member who had
 * resolved things themselves could not withdraw, so a reviewer spent clinical
 * time on a closed situation and then made contact about a crisis the member
 * considers over. Unwanted contact in a marriage-crisis context is not a
 * neutral cost.
 *
 * Nothing is lost by cancelling. The CHECK explicitly permits a cancelled row
 * to keep `reviewerId` and `claimedAt`, so a case a reviewer had opened stays
 * attributed to them -- unlike a release, this transition destroys no evidence
 * at all.
 *
 * The reason is deliberately NOT written to `reviewerFeedback`. That column is
 * what the member is told a reviewer concluded, and putting "superseded by a
 * later request" into it recreates the exact ambiguity this function exists to
 * remove. It goes to `logAudit` at the route instead.
 */
export async function cancelReview(input: {
  reviewId: string
  actor: CancelActor
}): Promise<TransitionResult> {
  const current = await prisma.humanReview.findUnique({
    where: { id: input.reviewId },
    select: {
      ...STATE_COLUMNS,
      // The owner, for the member branch only. Read through the case profile
      // because HumanReview has no member column of its own -- and read as an
      // id, never as a name: this module stays on the pseudonymous side of the
      // rule src/lib/reviews/queue.ts sets out.
      caseProfile: { select: { userId: true } },
    },
  })
  if (!current) return { ok: false, reason: 'NOT_FOUND' }

  if (input.actor.kind === 'MEMBER') {
    // Answered as though the row does not exist rather than as a refusal. A 403
    // would confirm to any signed-in member that a review id they guessed names
    // a real case, which is an oracle for who is in marriage counselling -- the
    // same reason the admin surface answers 401 where it could answer 403.
    if (current.caseProfile.userId !== input.actor.userId) {
      return { ok: false, reason: 'NOT_FOUND' }
    }

    // A member may withdraw a request nobody has picked up. Pulling a case out
    // from under a reviewer who is mid-call is its own harm: the reviewer is
    // holding a clinical situation and finds it gone, and the member gets no
    // handover from the one person who had already read their case. Staff can
    // cancel a claimed case precisely because they can speak to the holder
    // first.
    if (current.status !== 'PENDING') {
      return {
        ok: false,
        reason: 'FORBIDDEN_FOR_ACTOR',
        message:
          'A reviewer has already started on this request. Ask them to close it rather than withdrawing it.',
      }
    }
  }

  const refused = refusedTransition(current.status, 'CANCELLED')
  if (refused) return refused

  const cancelledAt = new Date()

  const moved = await prisma.humanReview.updateMany({
    // The same guarded shape as claim and complete: the state the caller
    // believed the row was in goes into the `where`, so a cancellation that
    // raced a claim, or raced an answer, matches nothing instead of landing on
    // top of it. A member's withdrawal arriving a millisecond after a reviewer
    // claimed the case must not take it away from them.
    where: { id: input.reviewId, status: current.status },
    // `reviewerId` and `claimedAt` are untouched, which is what the CANCELLED
    // branch of the CHECK is written to allow. A reviewer who opened this case
    // stays named on it.
    data: { status: 'CANCELLED', cancelledAt },
  })
  if (moved.count === 0) {
    return { ok: false, reason: 'LOST_RACE', status: await statusNow(input.reviewId) }
  }

  return {
    ok: true,
    review: {
      id: current.id,
      status: 'CANCELLED',
      reviewerId: current.reviewerId,
      claimedAt: current.claimedAt,
      completedAt: null,
      cancelledAt,
    },
  }
}

/**
 * What a release reports beyond the row's new state.
 *
 * `releasedHolderId` is not on ReviewState because ReviewState describes the row
 * as it now is, and this reviewer is precisely who the row no longer names. The
 * route needs it to write the audit line, which is the only surviving record of
 * the claim once the columns are nulled.
 */
export type ReleaseResult = TransitionResult & { releasedHolderId?: string | null }

/**
 * A supervisor puts an abandoned claim back in the queue.
 *
 * This was declined once, and the reasoning was sound as far as it went: the
 * CHECK's PENDING branch forces `reviewerId` and `claimedAt` back to null, so a
 * released row is bit-identical to one nobody ever touched, and the fact that a
 * named reviewer opened a member's clinical case and put it back is destroyed.
 * What that reasoning got wrong is the sequencing. The fact being traded against
 * it is a person in marriage crisis waiting unboundedly for an answer nobody is
 * going to give them, because the only alternative today is an operator writing
 * an UPDATE by hand -- which is slower and less accountable than this, not more.
 *
 * The accountability is kept a different way. The route is gated on
 * ADMIN/SUPER_ADMIN rather than offered to the holder as self-service, so the
 * act stays attributable to a person at the moment it happens, which is most of
 * what a durable event row would have given. `logAudit` carries the released
 * holder's id and the actor's; that is an interim account, because logAudit
 * swallows its own failures, and a durable `ReviewClaimEvent` row is the real
 * answer.
 */
export async function releaseReview(input: {
  reviewId: string
  actorId: string
}): Promise<ReleaseResult> {
  const current = await prisma.humanReview.findUnique({
    where: { id: input.reviewId },
    select: STATE_COLUMNS,
  })
  if (!current) return { ok: false, reason: 'NOT_FOUND' }

  // CLAIMED is the only state PENDING may follow, so this refuses releasing a
  // case nobody claimed, and one already answered or withdrawn -- the last of
  // which would otherwise re-open a closed case into the live queue with its
  // answer still sitting on the row.
  const refused = refusedTransition(current.status, 'PENDING')
  if (refused) return refused

  const moved = await prisma.humanReview.updateMany({
    // `current.status` and not the literal 'CLAIMED', which is what claim,
    // complete and cancel all pin. The two are the same value today only
    // because PERMITTED gives PENDING exactly one predecessor; the day it gains
    // a second, a literal here would let a release land on a row that had moved
    // out from under the supervisor -- the race every other transition in this
    // module pins the status to lose. What the caller believed, not what the
    // table happens to allow.
    //
    // The holder is pinned beside it for the reason completion pins it: a
    // release that raced a handover would otherwise unseat whoever holds the
    // case now rather than the person the supervisor actually decided about.
    where: { id: input.reviewId, status: current.status, reviewerId: current.reviewerId },
    // Both columns are nulled because the CHECK's PENDING branch requires it. A
    // waiting case that still named a reviewer would look claimed to every
    // query and be worked by nobody, which is the state this exists to clear.
    data: { status: 'PENDING', reviewerId: null, claimedAt: null },
  })
  if (moved.count === 0) {
    return { ok: false, reason: 'LOST_RACE', status: await statusNow(input.reviewId) }
  }

  return {
    ok: true,
    releasedHolderId: current.reviewerId,
    review: {
      id: current.id,
      status: 'PENDING',
      reviewerId: null,
      claimedAt: null,
      completedAt: null,
      cancelledAt: null,
    },
  }
}

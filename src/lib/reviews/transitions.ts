import {
  type Prisma,
  type ReviewClaimEventActor,
  type ReviewClaimEventKind,
  type ReviewStatus,
} from '@prisma/client'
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
 *
 * Every move also writes one `ReviewClaimEvent`, inside the same transaction as
 * its UPDATE. The row's own columns are not a history -- a release nulls the
 * reviewer who held the case, because the CHECK requires it -- so the event
 * table is the only durable account of who held a member's case and who moved
 * it. If that row cannot be written the transaction throws and the move is
 * rolled back with it: a move that cannot be accounted for does not happen.
 * The guarded `updateMany` keeps its shape inside the transaction, so the race
 * protection above is unchanged; the transaction adds atomicity, not
 * serialisation.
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
 * The floor and ceiling on why a case was withdrawn or released.
 *
 * The ceiling is shorter than a reviewer's answer on purpose. This is a line of
 * context for whoever reads the history later -- "member called and said they
 * had reconciled", "reviewer on sick leave, case is urgent" -- and not a
 * clinical note. It matches the VarChar(1000) the event column holds, and
 * Postgres raises rather than truncating, so enforcing it here is what turns an
 * over-long reason into a refusal a person can act on instead of a 500.
 *
 * The floor applies to staff only, and is the reveal log's floor: a withdrawal
 * or a release is a decision about somebody else's clinical case, the reason is
 * the one part of the record a later reader cannot reconstruct from anywhere
 * else, and "because" is not one. The review_claim_events_reason_stated CHECK
 * enforces the same number on the same trimmed string, so a reason this module
 * accepts is never one the database then rejects. Exported because the routes
 * and the queue's own form must agree with it.
 */
export const TRANSITION_REASON_MIN_LENGTH = 10
export const TRANSITION_REASON_MAX_LENGTH = 1_000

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
  /**
   * The stated reason is missing, too short or too long. Checked here as well
   * as at the route because a route is not the only caller this module will
   * ever have, and otherwise the database CHECK would be the first thing to
   * notice -- as a 500.
   */
  | { ok: false; reason: 'REASON_INVALID'; message: string }

type ReasonRefusal = { ok: false; reason: 'REASON_INVALID'; message: string }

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
 * The trimmed reason, or a refusal naming the bounds.
 *
 * Trimmed with JS `.trim()`, whose character set the event table's CHECK
 * spells out by codepoint, so both layers measure the same string. `required`
 * is false only for a member withdrawing their own request: theirs may be
 * absent, and an all-whitespace one is stored as absent rather than refused,
 * because a member in distress should not be told their blank note was wrong.
 */
function statedReason(
  raw: string | null | undefined,
  required: boolean
): { ok: true; reason: string | null } | ReasonRefusal {
  const reason = (raw ?? '').trim()
  if (!required && reason.length === 0) return { ok: true, reason: null }
  if (required && reason.length < TRANSITION_REASON_MIN_LENGTH) {
    return {
      ok: false,
      reason: 'REASON_INVALID',
      message: `This needs a stated reason of at least ${TRANSITION_REASON_MIN_LENGTH} characters.`,
    }
  }
  if (reason.length > TRANSITION_REASON_MAX_LENGTH) {
    return {
      ok: false,
      reason: 'REASON_INVALID',
      message: `A stated reason is at most ${TRANSITION_REASON_MAX_LENGTH} characters.`,
    }
  }
  return { ok: true, reason }
}

/**
 * Read only after a write missed, so the caller can be told what the case
 * became rather than merely that they failed. It can have moved again since,
 * which is why this is reported as the state now and not as the state that beat
 * them. Read on the transaction the miss happened in, so one move talks to one
 * connection from start to finish.
 */
async function statusNow(
  tx: Prisma.TransactionClient,
  reviewId: string
): Promise<ReviewStatus | null> {
  const row = await tx.humanReview.findUnique({
    where: { id: reviewId },
    select: { status: true },
  })
  return row?.status ?? null
}

/**
 * The row as a move needs it: its state, plus the keys the event is written
 * with.
 *
 * The pseudonym is read off User and not off CovenantCaseProfile, whose own
 * subjectId is a nullable mirror -- the mistake
 * 20260915010000_case_access_subject_required corrected in the reveal log.
 * User.subjectId is NOT NULL and generated for every account, so the event can
 * always carry it. `userId` is read for the member-withdrawal ownership check
 * only and is never written anywhere by this module.
 */
function readForMove(tx: Prisma.TransactionClient, reviewId: string) {
  return tx.humanReview.findUnique({
    where: { id: reviewId },
    select: {
      ...STATE_COLUMNS,
      caseProfile: {
        select: { userId: true, user: { select: { subjectId: true } } },
      },
    },
  })
}

/**
 * Writes the event for a move that has just landed, on the same transaction.
 *
 * It must be called on `tx` and awaited before the transaction callback
 * returns. Called on the singleton, or after the transaction resolves, a
 * failure here would leave the move committed and unrecorded -- exactly the
 * hole logAudit left, which this table exists to close. The integration suite
 * injects a failure into this insert and asserts the move was rolled back.
 */
async function recordMove(
  tx: Prisma.TransactionClient,
  event: {
    reviewId: string
    subjectId: string
    kind: ReviewClaimEventKind
    fromStatus: ReviewStatus
    actorKind: ReviewClaimEventActor
    staffUserId: string | null
    previousHolderId: string | null
    reason: string | null
  }
): Promise<void> {
  // Field by field rather than spread, so a key added to the argument later
  // does not reach an append-only table without somebody deciding it should.
  await tx.reviewClaimEvent.create({
    data: {
      reviewId: event.reviewId,
      subjectId: event.subjectId,
      kind: event.kind,
      fromStatus: event.fromStatus,
      actorKind: event.actorKind,
      staffUserId: event.staffUserId,
      previousHolderId: event.previousHolderId,
      reason: event.reason,
    },
  })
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
  return prisma.$transaction(async (tx): Promise<TransitionResult> => {
    const current = await readForMove(tx, input.reviewId)
    if (!current) return { ok: false, reason: 'NOT_FOUND' }

    const refused = refusedTransition(current.status, 'CLAIMED')
    if (refused) return refused

    const claimedAt = new Date()

    const moved = await tx.humanReview.updateMany({
      // `status` here, not just `id`. This is the whole of the concurrency
      // guarantee: the second of two simultaneous claims finds the row no longer
      // PENDING and matches zero rows.
      where: { id: input.reviewId, status: current.status },
      data: { status: 'CLAIMED', claimedAt, reviewerId: input.reviewerId },
    })
    if (moved.count === 0) {
      return { ok: false, reason: 'LOST_RACE', status: await statusNow(tx, input.reviewId) }
    }

    await recordMove(tx, {
      reviewId: current.id,
      subjectId: current.caseProfile.user.subjectId,
      kind: 'CLAIM',
      fromStatus: current.status,
      actorKind: 'STAFF',
      staffUserId: input.reviewerId,
      // Only a waiting case can be claimed, and a waiting case names nobody.
      previousHolderId: current.reviewerId,
      reason: null,
    })

    // Composed from what was just written rather than read back. A re-read would
    // be a further statement whose answer could already be stale once the
    // transaction commits, and it would report someone else's later change as
    // though it were the result of this claim.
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
  })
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
 *
 * The event records the move and not the answer. The answer is clinical text
 * addressed to the member and lives in `reviewerFeedback` only; a copy in an
 * append-only table could never be corrected or erased with the case.
 */
export async function completeReview(input: {
  reviewId: string
  reviewerId: string
  feedback: string
}): Promise<TransitionResult> {
  return prisma.$transaction(async (tx): Promise<TransitionResult> => {
    const current = await readForMove(tx, input.reviewId)
    if (!current) return { ok: false, reason: 'NOT_FOUND' }

    // CLAIMED is the only state COMPLETED may follow, which is what stops a case
    // going from asked straight to answered without anybody having read it.
    const refused = refusedTransition(current.status, 'COMPLETED')
    if (refused) return refused

    if (current.reviewerId !== input.reviewerId) {
      return { ok: false, reason: 'HELD_BY_ANOTHER', heldBy: current.reviewerId }
    }

    const completedAt = new Date()

    const moved = await tx.humanReview.updateMany({
      // The holder is pinned alongside the status: a completion that raced a
      // cancellation, or one that raced a change of hands, matches nothing
      // rather than landing on top of it.
      where: { id: input.reviewId, status: current.status, reviewerId: input.reviewerId },
      data: { status: 'COMPLETED', completedAt, reviewerFeedback: input.feedback },
    })
    if (moved.count === 0) {
      return { ok: false, reason: 'LOST_RACE', status: await statusNow(tx, input.reviewId) }
    }

    await recordMove(tx, {
      reviewId: current.id,
      subjectId: current.caseProfile.user.subjectId,
      kind: 'COMPLETE',
      fromStatus: current.status,
      actorKind: 'STAFF',
      staffUserId: input.reviewerId,
      previousHolderId: current.reviewerId,
      reason: null,
    })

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
  })
}

/**
 * Who is withdrawing a case, and therefore what they are allowed to withdraw.
 *
 * Two callers reach `cancelReview` and they are not interchangeable. A member
 * withdrawing their own request is saying "I no longer need this". A staff
 * member cancelling is saying "this queue entry should not be worked", which is
 * a decision about somebody else's case and carries the further reach that goes
 * with it -- and the obligation to say why.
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
 * The CHECK permits a cancelled row to keep `reviewerId` and `claimedAt`, so a
 * case a reviewer had opened stays attributed to them on the row itself; the
 * event records the holder too, beside who withdrew it and why.
 *
 * The reason is deliberately NOT written to `reviewerFeedback`. That column is
 * what the member is told a reviewer concluded, and putting "superseded by a
 * later request" into it recreates the exact ambiguity this function exists to
 * remove. A staff reason is required and goes on the event row. A member's is
 * optional -- they owe nobody an explanation -- and is not written to the event
 * (see below).
 */
export async function cancelReview(input: {
  reviewId: string
  actor: CancelActor
  reason?: string | null
}): Promise<TransitionResult> {
  // Before the transaction opens: a refused reason is the caller's to fix and
  // needs no connection to say so.
  const stated = statedReason(input.reason, input.actor.kind === 'STAFF')
  if (!stated.ok) return stated

  return prisma.$transaction(async (tx): Promise<TransitionResult> => {
    const current = await readForMove(tx, input.reviewId)
    if (!current) return { ok: false, reason: 'NOT_FOUND' }

    if (input.actor.kind === 'MEMBER') {
      // Answered as though the row does not exist rather than as a refusal. A
      // 403 would confirm to any signed-in member that a review id they guessed
      // names a real case, which is an oracle for who is in marriage counselling
      // -- the same reason the admin surface answers 401 where it could answer
      // 403.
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

    const moved = await tx.humanReview.updateMany({
      // The same guarded shape as claim and complete: the state the caller
      // believed the row was in goes into the `where`, so a cancellation that
      // raced a claim, or raced an answer, matches nothing instead of landing on
      // top of it. A member's withdrawal arriving a millisecond after a reviewer
      // claimed the case must not take it away from them.
      where: { id: input.reviewId, status: current.status },
      // `reviewerId` and `claimedAt` are untouched, which is what the CANCELLED
      // branch of the CHECK is written to allow. A reviewer who opened this case
      // stays named on it. `reviewerFeedback` is untouched as well; see above.
      data: { status: 'CANCELLED', cancelledAt },
    })
    if (moved.count === 0) {
      return { ok: false, reason: 'LOST_RACE', status: await statusNow(tx, input.reviewId) }
    }

    await recordMove(tx, {
      reviewId: current.id,
      subjectId: current.caseProfile.user.subjectId,
      kind: 'CANCEL',
      fromStatus: current.status,
      actorKind: input.actor.kind,
      // A member's own User.id is never written here; the member is already
      // named by subjectId, and the CHECK refuses a member row with an actor id.
      staffUserId: input.actor.kind === 'STAFF' ? input.actor.staffUserId : null,
      previousHolderId: current.reviewerId,
      // Only a staff reason is written. A member's note is validated above but
      // kept out of this table: it cannot be erased, and a member's own words
      // must not outlive their account deletion. The withdraw route keeps the
      // note in the general audit log, as it did before this table existed.
      reason: input.actor.kind === 'STAFF' ? stated.reason : null,
    })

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
  })
}

/**
 * What a release reports beyond the row's new state.
 *
 * `releasedHolderId` is not on ReviewState because ReviewState describes the row
 * as it now is, and this reviewer is precisely who the row no longer names. The
 * durable record of them is the event row written with the release; this field
 * lets the route mirror it into the general audit log as well.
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
 * going to give them, because the only alternative was an operator writing an
 * UPDATE by hand -- which is slower and less accountable than this, not more.
 *
 * The accountability is kept two ways. The route is gated on ADMIN/SUPER_ADMIN
 * rather than offered to the holder as self-service, so the act stays
 * attributable to a supervisor at the moment it happens. And the released
 * holder is written to a `ReviewClaimEvent` in the same transaction as the
 * UPDATE that erases them from the row, with the supervisor and their stated
 * reason: the release cannot land without that row, and the row cannot be
 * edited or deleted afterwards.
 */
export async function releaseReview(input: {
  reviewId: string
  actorId: string
  reason: string
}): Promise<ReleaseResult> {
  const stated = statedReason(input.reason, true)
  if (!stated.ok) return stated

  return prisma.$transaction(async (tx): Promise<ReleaseResult> => {
    const current = await readForMove(tx, input.reviewId)
    if (!current) return { ok: false, reason: 'NOT_FOUND' }

    // CLAIMED is the only state PENDING may follow, so this refuses releasing a
    // case nobody claimed, and one already answered or withdrawn -- the last of
    // which would otherwise re-open a closed case into the live queue with its
    // answer still sitting on the row.
    const refused = refusedTransition(current.status, 'PENDING')
    if (refused) return refused

    const moved = await tx.humanReview.updateMany({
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
      // case now rather than the person the supervisor actually decided about --
      // and the event below would name the wrong reviewer as released.
      where: { id: input.reviewId, status: current.status, reviewerId: current.reviewerId },
      // Both columns are nulled because the CHECK's PENDING branch requires it. A
      // waiting case that still named a reviewer would look claimed to every
      // query and be worked by nobody, which is the state this exists to clear.
      data: { status: 'PENDING', reviewerId: null, claimedAt: null },
    })
    if (moved.count === 0) {
      return { ok: false, reason: 'LOST_RACE', status: await statusNow(tx, input.reviewId) }
    }

    // The fact the UPDATE above just erased, written before the transaction can
    // commit. review_claim_events_holder_agrees refuses a RELEASE row without a
    // previous holder, so this cannot silently record a release of nobody.
    await recordMove(tx, {
      reviewId: current.id,
      subjectId: current.caseProfile.user.subjectId,
      kind: 'RELEASE',
      fromStatus: current.status,
      actorKind: 'STAFF',
      staffUserId: input.actorId,
      previousHolderId: current.reviewerId,
      reason: stated.reason,
    })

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
  })
}

/**
 * What a member's clinical request is replaced with when it has to outlive
 * their account. Plain words rather than an empty string, so a reviewer who
 * opens the Withdrawn filter sees why the case says nothing.
 */
export const ERASED_SUMMARY = 'Removed when the member deleted their account.'

/**
 * A member's cases, dealt with as part of deleting their account.
 *
 * Deleting every review outright used to be the whole of this step. It cannot
 * be any more: review_claim_events and case_access_events are append-only and
 * hold Restrict keys on the reviews they describe, so a case that anybody ever
 * claimed, withdrew, released or revealed can no longer be deleted -- and the
 * record that a named reviewer held it, or was told who it belonged to, is
 * precisely what must survive. Left alone, that would make an erasure request
 * fail outright for nearly every member who ever asked for a reviewer.
 *
 * So the cases split in two, inside the caller's transaction:
 *
 *  - a case with no history is deleted, as before;
 *  - a case with history is kept, de-identified and closed. Its free text --
 *    the member's own request, the drafted brief, the reviewer's answer -- is
 *    removed, and if it was still open it is withdrawn with an
 *    ACCOUNT_DELETION event, so it leaves the live queue and the history says
 *    why. What remains is keyed on the pseudonym alone, which once the User row
 *    is anonymised and users_phi is gone names nobody -- the same reasoning
 *    account-deletion.ts gives for counselling history.
 *
 * The member's reviews are locked first. Without that a reviewer's claim could
 * land between the history check and the delete, write an event, and turn the
 * delete into a foreign-key failure; with it the claim waits, then finds the
 * row gone or withdrawn and is told it lost.
 *
 * Returns how many cases were kept, so the caller knows whether the case
 * profile they hang off can be deleted too.
 */
export async function retireReviewsForDeletedAccount(
  tx: Prisma.TransactionClient,
  caseProfileId: string
): Promise<{ deleted: number; retained: number }> {
  await tx.$queryRaw`SELECT "id" FROM "human_reviews" WHERE "caseProfileId" = ${caseProfileId} FOR UPDATE`

  const reviews = await tx.humanReview.findMany({
    where: { caseProfileId },
    select: {
      ...STATE_COLUMNS,
      caseProfile: { select: { user: { select: { subjectId: true } } } },
      _count: { select: { claimEvents: true, accessEvents: true } },
    },
  })

  const withoutHistory = reviews
    .filter((r) => r._count.claimEvents === 0 && r._count.accessEvents === 0)
    .map((r) => r.id)
  const withHistory = reviews.filter((r) => !withoutHistory.includes(r.id))

  if (withoutHistory.length > 0) {
    await tx.humanReview.deleteMany({ where: { id: { in: withoutHistory } } })
  }

  for (const review of withHistory) {
    if (review.status === 'PENDING' || review.status === 'CLAIMED') {
      const refused = refusedTransition(review.status, 'CANCELLED')
      if (refused) throw new Error(refused.message)

      // The same guarded shape as every other move, although the lock above
      // means nothing can have changed the row since it was read.
      const moved = await tx.humanReview.updateMany({
        where: { id: review.id, status: review.status },
        data: { status: 'CANCELLED', cancelledAt: new Date() },
      })
      if (moved.count !== 1) {
        throw new Error(`Review ${review.id} moved while its account was being deleted.`)
      }

      await recordMove(tx, {
        reviewId: review.id,
        subjectId: review.caseProfile.user.subjectId,
        kind: 'CANCEL',
        fromStatus: review.status,
        actorKind: 'ACCOUNT_DELETION',
        staffUserId: null,
        // The reviewer stays named on the row -- the CHECK's CANCELLED branch
        // keeps them -- and on the event, which is the account of who held it.
        previousHolderId: review.reviewerId,
        reason: null,
      })
    }
  }

  if (withHistory.length > 0) {
    await tx.humanReview.updateMany({
      where: { id: { in: withHistory.map((r) => r.id) } },
      data: {
        submittedSummary: ERASED_SUMMARY,
        briefText: null,
        briefModel: null,
        briefGeneratedAt: null,
        reviewerFeedback: null,
      },
    })
  }

  return { deleted: withoutHistory.length, retained: withHistory.length }
}

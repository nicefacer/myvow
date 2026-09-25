import { prisma } from '@/lib/prisma'
import { getIdentity } from '@/lib/identity'

/**
 * Naming the member behind a pseudonymous case.
 *
 * src/lib/reviews/queue.ts took identity off every list a reviewer reads: a
 * case arrives as a subject token, a risk level, a priority and a brief. That
 * was never meant to say nobody may ever know who it is. A safeguarding
 * referral needs a name; so does a phone call to somebody in danger. What it
 * said is that knowing should be an act somebody performs and answers for,
 * rather than a column that arrives with the list whether or not it was needed.
 *
 * This is that act. Two decisions make it worth anything.
 *
 * The log is written first, and the identity is read second, in one
 * transaction. Written the other way round -- look up the name, return it, then
 * record that it happened -- a failure in the second step yields a name that
 * was read and an audit trail that says it never was. So the order here is not
 * a style preference: if the insert fails, this function throws before anything
 * has fetched a name, and the transaction rolls the attempt back with it. An
 * access that cannot be accounted for does not happen.
 *
 * And the reason is required, with a floor. The reason column is the only part
 * of a row that a later investigation actually reads -- who, whose case and
 * when are all recoverable from elsewhere, and why is not. A log of one-word
 * entries accounts for nothing while looking like it accounts for everything,
 * which is worse than having no log, because people trust it.
 */

/**
 * The floor and ceiling on a stated reason.
 *
 * Exported because three layers enforce the same bounds and must not drift: the
 * route's Zod schema, the guard below, and the case_access_events_reason_stated
 * CHECK constraint in the migration. The column is VarChar(500), and Postgres
 * raises rather than truncating, so a ceiling enforced above the database is
 * what turns an over-long reason into a refusal a reviewer can act on instead
 * of a 500.
 *
 * All three layers measure the same string: the trimmed one. The CHECK trims
 * the exact set of characters JS `.trim()` removes, spelled out codepoint by
 * codepoint in the migration, so a reason this module accepts can never be one
 * the database then rejects as a 500.
 */
export const REASON_MIN_LENGTH = 10
export const REASON_MAX_LENGTH = 500

export interface RevealIdentityInput {
  reviewId: string
  staffUserId: string
  reason: string
  ipAddress: string | null
  userAgent: string | null
}

/**
 * What a reveal returns: a name and an address to reach it at.
 *
 * Deliberately narrower than getIdentity's Identity, which also carries the
 * pseudonym and the phone number. The pseudonym in particular must never travel
 * back to a client alongside a name -- that pairing is the one thing the whole
 * pseudonymisation scheme exists to keep apart.
 */
export interface RevealedIdentity {
  firstName: string
  lastName: string
  email: string
}

/**
 * The stated reason is missing or too short to be one.
 *
 * Typed, and branched on by `name` rather than `instanceof`, for the reason
 * src/lib/baa.ts gives: a route has to turn this into a 400 and everything else
 * into a 500, and the only other way to tell them apart is a regex on a message
 * that breaks the day somebody rewords it.
 */
export class RevealReasonError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RevealReasonError'
  }
}

/** No review by that id, so there is no case to reveal anybody for. */
export class ReviewNotFoundError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ReviewNotFoundError'
  }
}

/**
 * Records the access, then returns the member's identity.
 *
 * Throws RevealReasonError before touching the database, ReviewNotFoundError
 * for an unknown review, and whatever the database raised if the log row could
 * not be written -- in which case no name was ever fetched.
 */
export async function revealIdentity(input: RevealIdentityInput): Promise<RevealedIdentity> {
  const reason = input.reason.trim()
  if (reason.length < REASON_MIN_LENGTH) {
    throw new RevealReasonError(
      `A reveal needs a stated reason of at least ${REASON_MIN_LENGTH} characters.`
    )
  }
  if (reason.length > REASON_MAX_LENGTH) {
    throw new RevealReasonError(
      `A stated reason is at most ${REASON_MAX_LENGTH} characters.`
    )
  }

  return prisma.$transaction(async (tx) => {
    // Resolves the case, not the person. Every column selected here is a key --
    // the account the case hangs off, and the pseudonym the log is indexed by --
    // and none of them is a name, so this read does not need to be accounted for
    // and the log row could not be written without it. Nothing that identifies
    // anybody is fetched until after the insert below.
    //
    // The pseudonym is taken from User, not from CovenantCaseProfile. The
    // profile's own subjectId is a mirror and is nullable, so reading it writes
    // a null pseudonym for any case whose mirror was never backfilled -- and a
    // null drops the row out of the @@index([subjectId, createdAt]) accounting
    // query silently, leaving a log that is complete only for the members who
    // happen to have been mirrored. User.subjectId is the authoritative column,
    // is NOT NULL, and is reachable here through the relation the profile
    // already declares, so it costs no extra round trip.
    const review = await tx.humanReview.findUnique({
      where: { id: input.reviewId },
      select: {
        id: true,
        caseProfile: {
          select: { userId: true, user: { select: { subjectId: true } } },
        },
      },
    })
    if (!review) {
      throw new ReviewNotFoundError(`No review ${input.reviewId} to reveal an identity for.`)
    }

    await tx.caseAccessEvent.create({
      data: {
        reviewId: review.id,
        // Always written, never null: the column is NOT NULL and this value
        // came off User, where the pseudonym is generated and required. A row
        // that reached the log without one would be invisible to the per-person
        // accounting query the subjectId index exists to serve.
        subjectId: review.caseProfile.user.subjectId,
        staffUserId: input.staffUserId,
        reason,
        ipAddress: input.ipAddress,
        userAgent: input.userAgent,
      },
    })

    // On tx, not on the singleton: a read outside the transaction would survive
    // a rollback of the insert beside it, which is the same hole the ordering
    // above closes, reached from the other side.
    const identity = await getIdentity(review.caseProfile.userId, tx)
    if (!identity) {
      // The case profile holds a required foreign key to this user, so reaching
      // here means the row went missing underneath a Restrict constraint.
      // Nothing a caller did, and nothing a caller can fix.
      throw new Error(
        `Case ${review.id} points at user ${review.caseProfile.userId}, which has no identity record.`
      )
    }

    // Mapped field by field rather than spread, the rule queue.ts sets for the
    // same reason: a spread is how a pseudonym or a phone number joins the
    // response silently on the day getIdentity grows a field, with nothing in
    // this file naming it.
    return {
      firstName: identity.firstName,
      lastName: identity.lastName,
      email: identity.email,
    }
  })
}

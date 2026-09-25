import { prisma } from '@/lib/prisma'
import { getIdentity } from '@/lib/identity'
import { REASON_MIN_LENGTH, REASON_MAX_LENGTH } from '@/lib/reveal-reason'

/**
 * Naming the person behind a pseudonymous row on a general admin surface.
 *
 * The staff-facing lists -- users, reports, church rosters, staff, volunteers,
 * moderation, payroll -- were made pseudonymous the same way the review queue
 * was: a row arrives as a subject token and operational columns, never a name.
 * That was never meant to say nobody may ever know who it is. An operational
 * question -- a payroll correction, a safeguarding call, a duplicate account --
 * sometimes needs a name. What it said is that knowing should be an act somebody
 * performs and answers for, rather than a column that arrives with every list.
 *
 * This is that act, generalised from src/lib/reviews/reveal.ts, which does the
 * same thing for one clinical case. The two decisions that make it worth
 * anything are the same:
 *
 *   - The log row is written FIRST and the name read SECOND, in one
 *     transaction. Written the other way round, a failure in the second step
 *     would yield a name that was read and an audit trail saying it never was.
 *     So if the insert fails, this throws before any name is fetched and the
 *     transaction rolls the attempt back with it.
 *   - The reason is required, with a floor. A log of one-word entries accounts
 *     for nothing while looking like it accounts for everything.
 */

// Re-exported from the client-safe module so server callers can keep importing
// the bounds from here, while the browser reveal control imports them from
// @/lib/reveal-reason without pulling PrismaClient into the bundle. The
// identity_access_events_reason_stated CHECK enforces the same floor in the DB.
export { REASON_MIN_LENGTH, REASON_MAX_LENGTH }

/**
 * The admin surfaces a reveal can be performed from. A closed set, so the log's
 * `surface` column stays a small vocabulary an investigation can group by rather
 * than free text that drifts per caller. Add a value here when a new surface
 * gains a reveal control; the route validates against this list.
 */
export const REVEAL_SURFACES = [
  'admin_users',
  'reports',
  'church_members',
  'staff',
  'coaches',
  'volunteers',
  'moderation',
  'payroll',
  // A coach naming the member behind a chat-assistant crisis escalation routed
  // to them, so they can respond. The only surface a COACH (not staff) may
  // reveal from, gated to CHAT_ASSISTANT escalations by its own route.
  'escalation',
] as const

export type RevealSurface = (typeof REVEAL_SURFACES)[number]

/**
 * What a reveal returns: a name and an address to reach it at. Deliberately
 * narrower than getIdentity's Identity -- it never carries the pseudonym or the
 * phone number, because the pseudonym travelling back beside a name is the one
 * pairing the whole scheme exists to keep apart.
 */
export interface RevealedIdentity {
  firstName: string
  lastName: string
  email: string
}

/** The stated reason is missing or too short to be one. Branched on by `name`. */
export class RevealReasonError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RevealReasonError'
  }
}

/** No user by that id, so there is nobody to name. */
export class RevealUserNotFoundError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RevealUserNotFoundError'
  }
}

export interface RevealMemberIdentityInput {
  /** The account being named. The client already holds this everywhere; it is
   * the pseudonym, not this, that must never travel beside a name. */
  userId: string
  staffUserId: string
  surface: RevealSurface
  reason: string
  ipAddress: string | null
  userAgent: string | null
}

/**
 * Records the access, then returns the person's identity.
 *
 * Throws RevealReasonError before touching the database, RevealUserNotFoundError
 * for an unknown user, and whatever the database raised if the log row could not
 * be written -- in which case no name was ever fetched.
 */
export async function revealMemberIdentity(
  input: RevealMemberIdentityInput
): Promise<RevealedIdentity> {
  const reason = input.reason.trim()
  if (reason.length < REASON_MIN_LENGTH) {
    throw new RevealReasonError(
      `A reveal needs a stated reason of at least ${REASON_MIN_LENGTH} characters.`
    )
  }
  if (reason.length > REASON_MAX_LENGTH) {
    throw new RevealReasonError(`A stated reason is at most ${REASON_MAX_LENGTH} characters.`)
  }

  return prisma.$transaction(async (tx) => {
    // Resolves the account to its pseudonym, not to a name. subjectId is a key,
    // NOT NULL and generated for every user, so the log row can always be
    // written and nothing that identifies anybody is fetched before the insert.
    const user = await tx.user.findUnique({
      where: { id: input.userId },
      select: { subjectId: true },
    })
    if (!user) {
      throw new RevealUserNotFoundError(`No user ${input.userId} to reveal an identity for.`)
    }

    await tx.identityAccessEvent.create({
      data: {
        subjectId: user.subjectId,
        staffUserId: input.staffUserId,
        surface: input.surface,
        reason,
        ipAddress: input.ipAddress,
        userAgent: input.userAgent,
      },
    })

    // On tx, not the singleton: a read outside the transaction would survive a
    // rollback of the insert beside it -- the same hole the ordering closes,
    // reached from the other side.
    const identity = await getIdentity(input.userId, tx)
    if (!identity) {
      throw new Error(
        `User ${input.userId} has a row but no identity record to reveal.`
      )
    }

    // Field by field, never a spread: a spread is how the pseudonym or phone
    // number joins the response silently the day getIdentity grows a field.
    return {
      firstName: identity.firstName,
      lastName: identity.lastName,
      email: identity.email,
    }
  })
}

import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { logAudit } from '@/lib/audit'
import { TRANSITION_REASON_MAX_LENGTH, cancelReview } from '@/lib/reviews/transitions'
import { transitionFailed, transitionResponse } from '@/lib/reviews/transition-response'

/**
 * A member withdraws their own request for a reviewer.
 *
 * The other half of POST /api/chatrestore/request-review, and it should have
 * shipped with it. A member who asked for help and then resolved things
 * themselves had no way to say so, so a reviewer spent clinical time on a closed
 * situation and then made contact about a crisis the member considers over.
 * Unwanted contact in a marriage-crisis context is not a neutral cost, and the
 * member had no way to prevent it.
 *
 * The subject comes from the session, the same rule the request route follows.
 * `cancelReview` checks that this member owns the case and answers 404 when they
 * do not, rather than 403: a refusal that distinguished "not yours" from "no
 * such case" would tell any signed-in member whether a review id they guessed is
 * real, which is an oracle for who is in counselling.
 *
 * Only from PENDING. Once a reviewer has opened the case, withdrawing it takes
 * a clinical situation out from under somebody mid-call and leaves the member
 * with no handover from the one person who had read their case; the route
 * answers 409 and says to ask the reviewer instead.
 */

const BodySchema = z.object({
  /**
   * Optional, unlike the staff cancel route.
   *
   * A member withdrawing their own request owes nobody an explanation, and a
   * required field here would be one more thing between a person in distress
   * and the thing they are trying to stop.
   */
  reason: z.string().trim().max(TRANSITION_REASON_MAX_LENGTH).optional(),
})

export async function POST(
  req: Request,
  { params }: { params: Promise<{ reviewId: string }> }
) {
  const { reviewId } = await params

  try {
    const session = await getServerSession(authOptions)
    const email = session?.user?.email
    if (!email) return NextResponse.json({ error: 'Please sign in first.' }, { status: 401 })

    const user = await prisma.user.findUnique({ where: { email }, select: { id: true } })
    if (!user) return NextResponse.json({ error: 'Please sign in first.' }, { status: 401 })

    // An absent body is a bare withdrawal, which is the common case: the button
    // sends nothing. Only a body that is present and malformed is refused.
    const parsed = BodySchema.safeParse((await req.json().catch(() => null)) ?? {})
    if (!parsed.success) {
      return NextResponse.json(
        { error: `A note about withdrawing is at most ${TRANSITION_REASON_MAX_LENGTH} characters.` },
        { status: 400 }
      )
    }

    const result = await cancelReview({
      reviewId,
      actor: { kind: 'MEMBER', userId: user.id },
      // Passed for its bounds to be checked. The transition records the
      // withdrawal itself durably, but deliberately not this note: the event
      // table cannot be erased, and a member's own words must not outlive their
      // account deletion.
      reason: parsed.data.reason ?? null,
    })

    if (!result.ok) return transitionResponse(result)

    // The note lives here, in the general audit log, and never in
    // `reviewerFeedback`: that column is what a reviewer concluded, and a
    // member's own words in it would read to staff as an answer that was never
    // given. The durable record of the withdrawal is the event row.
    await logAudit({
      userId: user.id,
      action: 'UPDATE',
      entity: 'HumanReview',
      entityId: reviewId,
      changes: {
        status: { old: 'PENDING', new: 'CANCELLED' },
        cancelledBy: { new: 'MEMBER' },
        ...(parsed.data.reason ? { cancelReason: { new: parsed.data.reason } } : {}),
      },
    })

    // Three fields, rather than the staff shape `transitionResponse` returns.
    // That shape carries `reviewerId`, which is a member of staff's user id, and
    // this is the one caller of a transition who is not staff. It happens to be
    // null on every row a member can cancel -- they may only withdraw from
    // PENDING -- but a response that is safe only because of an invariant
    // enforced two modules away is a response that leaks the day that invariant
    // changes.
    return NextResponse.json({
      id: result.review.id,
      status: result.review.status,
      cancelledAt: result.review.cancelledAt,
    })
  } catch (error) {
    return transitionFailed('withdraw', reviewId, error)
  }
}

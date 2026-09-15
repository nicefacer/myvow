import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { logAudit } from '@/lib/audit'
import { CANCEL_REASON_MAX_LENGTH, cancelReview } from '@/lib/reviews/transitions'
import {
  staffUserIdFrom,
  transitionFailed,
  transitionResponse,
  unauthorized,
} from '@/lib/reviews/transition-response'

/**
 * Staff take a case out of the queue without answering it.
 *
 * The gap this closes was not a missing convenience. With no cancel route, a
 * staff member holding a superseded or already-resolved case had two options:
 * leave it to breach its SLA and inflate every count of outstanding work, or
 * *complete* it -- which writes an invented `reviewerFeedback` under a named
 * reviewer and is afterwards indistinguishable from a real clinical answer. The
 * absence of this endpoint was pushing people into falsifying a clinical record.
 *
 * Legal from PENDING and from CLAIMED. A cancelled row keeps `reviewerId` and
 * `claimedAt` -- the CHECK is written to permit exactly that -- so cancelling a
 * case somebody had opened loses no evidence that they opened it.
 */

const BodySchema = z.object({
  /**
   * Why this case is being withdrawn.
   *
   * Required of staff, and not of the member (see the withdraw route). A member
   * withdrawing their own request owes nobody an explanation; a staff member
   * closing somebody else's request is making a decision about another person's
   * clinical case, and the record of it should say why.
   */
  reason: z.string().trim().min(1).max(CANCEL_REASON_MAX_LENGTH),
})

export async function POST(
  req: Request,
  { params }: { params: Promise<{ reviewId: string }> }
) {
  const { reviewId } = await params

  try {
    const session = await getServerSession(authOptions)
    const staffUserId = staffUserIdFrom(session)
    if (!staffUserId) return unauthorized()

    const parsed = BodySchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: `Cancelling a case needs a stated reason of 1 to ${CANCEL_REASON_MAX_LENGTH} characters.`,
        },
        { status: 400 }
      )
    }

    const result = await cancelReview({
      reviewId,
      actor: { kind: 'STAFF', staffUserId },
    })

    if (result.ok) {
      // The reason goes here and not into `reviewerFeedback`. That column is
      // what the member is told a reviewer concluded, and "superseded by a later
      // request" sitting in it is the same false clinical record the complete
      // route's holder check exists to prevent.
      //
      // This is an interim home. `logAudit` swallows its own failures, so a
      // cancellation whose audit write fails still succeeds silently; a durable
      // row alongside the review is the real answer and is a separate task.
      await logAudit({
        userId: staffUserId,
        action: 'UPDATE',
        entity: 'HumanReview',
        entityId: reviewId,
        changes: {
          status: { old: null, new: 'CANCELLED' },
          // The reason is recorded as a change to nothing rather than to a
          // column, because there is no column for it -- which is the point of
          // the note above.
          cancelReason: { new: parsed.data.reason },
          cancelledBy: { new: 'STAFF' },
        },
      })
    }

    return transitionResponse(result)
  } catch (error) {
    return transitionFailed('cancel', reviewId, error)
  }
}

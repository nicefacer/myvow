import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { logAudit } from '@/lib/audit'
import {
  TRANSITION_REASON_MAX_LENGTH,
  TRANSITION_REASON_MIN_LENGTH,
  cancelReview,
} from '@/lib/reviews/transitions'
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
 * case somebody had opened loses no evidence that they opened it, and the
 * ReviewClaimEvent written with the cancellation records the holder as well.
 */

const BodySchema = z.object({
  /**
   * Why this case is being withdrawn.
   *
   * Required of staff, with the same floor the library and the event table's
   * CHECK enforce, and not of the member (see the withdraw route). A member
   * withdrawing their own request owes nobody an explanation; a staff member
   * closing somebody else's request is making a decision about another
   * person's clinical case, and the record of it should say why. It was
   * `min(1)` here before, which let "x" stand as the whole account of that
   * decision.
   */
  reason: z
    .string()
    .trim()
    .min(TRANSITION_REASON_MIN_LENGTH)
    .max(TRANSITION_REASON_MAX_LENGTH),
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
          error: `Cancelling a case needs a stated reason of ${TRANSITION_REASON_MIN_LENGTH} to ${TRANSITION_REASON_MAX_LENGTH} characters.`,
        },
        { status: 400 }
      )
    }

    // The reason travels into the transition, which writes it to the
    // ReviewClaimEvent in the same transaction as the cancellation. It never
    // reaches `reviewerFeedback`: that column is what the member is told a
    // reviewer concluded, and "superseded by a later request" sitting in it is
    // the same false clinical record the complete route's holder check exists
    // to prevent.
    const result = await cancelReview({
      reviewId,
      actor: { kind: 'STAFF', staffUserId },
      reason: parsed.data.reason,
    })

    if (result.ok) {
      // An additional line in the general audit log, so this cancellation
      // appears beside everything else a staff account did. It is not the
      // evidence -- logAudit swallows its own failures -- the event row is.
      await logAudit({
        userId: staffUserId,
        action: 'UPDATE',
        entity: 'HumanReview',
        entityId: reviewId,
        changes: {
          status: { old: null, new: 'CANCELLED' },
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

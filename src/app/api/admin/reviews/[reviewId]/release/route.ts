import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { logAudit } from '@/lib/audit'
import {
  TRANSITION_REASON_MAX_LENGTH,
  TRANSITION_REASON_MIN_LENGTH,
  releaseReview,
} from '@/lib/reviews/transitions'
import {
  supervisorUserIdFrom,
  transitionFailed,
  transitionResponse,
  unauthorized,
} from '@/lib/reviews/transition-response'

/**
 * A supervisor puts an abandoned claim back in the queue.
 *
 * Without this, a reviewer who claims a case and then leaves -- illness, a
 * handover nobody completed, a wrong click -- blocks that member until somebody
 * with database access writes an UPDATE by hand. The member is in marriage
 * crisis and waiting for an answer nobody is going to give them, and the SLA
 * that was supposed to bound that wait goes on being breached with the case
 * showing as worked.
 *
 * ADMIN and SUPER_ADMIN only, and deliberately not the holder.
 *
 * Releasing nulls `reviewerId` and `claimedAt`, because the CHECK's PENDING
 * branch requires it, and that destroys the row's own record that a named
 * reviewer had a member's clinical case open. Self-service release would let
 * the holder erase that themselves. The durable record is the ReviewClaimEvent
 * `releaseReview` writes in the same transaction, naming the released holder,
 * the supervisor and the reason; a release whose event cannot be written does
 * not happen.
 */

const BodySchema = z.object({
  /**
   * Why the claim is being taken away. Required, because this is the one move
   * that erases evidence from the row, and a supervisor undoing somebody's
   * claim on a member's case should have to say why. Until now this route took
   * no body at all.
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
    const actorId = supervisorUserIdFrom(session)
    // 401 rather than 403 for a STAFF caller, matching the rest of this surface:
    // a 403 would tell any reviewer that the review id they guessed is real.
    if (!actorId) return unauthorized()

    const parsed = BodySchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: `Releasing a claim needs a stated reason of ${TRANSITION_REASON_MIN_LENGTH} to ${TRANSITION_REASON_MAX_LENGTH} characters.`,
        },
        { status: 400 }
      )
    }

    const result = await releaseReview({ reviewId, actorId, reason: parsed.data.reason })

    if (result.ok) {
      // An additional line in the general audit log. It is not the evidence:
      // logAudit swallows its own failures, and the release has already been
      // committed together with its event row by the time this runs.
      await logAudit({
        userId: actorId,
        action: 'UPDATE',
        entity: 'HumanReview',
        entityId: reviewId,
        changes: {
          status: { old: 'CLAIMED', new: 'PENDING' },
          reviewerId: { old: result.releasedHolderId ?? null, new: null },
          releaseReason: { new: parsed.data.reason },
        },
      })
    }

    return transitionResponse(result)
  } catch (error) {
    return transitionFailed('release', reviewId, error)
  }
}

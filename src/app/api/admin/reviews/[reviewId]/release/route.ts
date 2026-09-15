import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { logAudit } from '@/lib/audit'
import { releaseReview } from '@/lib/reviews/transitions'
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
 * branch requires it, and that destroys the only record that a named reviewer
 * had a member's clinical case open. Self-service release would let the holder
 * erase that themselves. Gating it on a supervisor keeps the act attributable to
 * a person at the moment it happens, which is most of what a durable event row
 * would have given -- and the audit line below carries both the released holder
 * and the supervisor who did it.
 *
 * `logAudit` swallows its own failures, so that line is an interim account
 * rather than a guarantee. The real answer is a durable `ReviewClaimEvent` row
 * that a release cannot succeed without, and that is a separate task.
 */
export async function POST(
  _req: Request,
  { params }: { params: Promise<{ reviewId: string }> }
) {
  const { reviewId } = await params

  try {
    const session = await getServerSession(authOptions)
    const actorId = supervisorUserIdFrom(session)
    // 401 rather than 403 for a STAFF caller, matching the rest of this surface:
    // a 403 would tell any reviewer that the review id they guessed is real.
    if (!actorId) return unauthorized()

    const result = await releaseReview({ reviewId, actorId })

    if (result.ok) {
      await logAudit({
        userId: actorId,
        action: 'UPDATE',
        entity: 'HumanReview',
        entityId: reviewId,
        changes: {
          status: { old: 'CLAIMED', new: 'PENDING' },
          // The whole point of the row. Once the UPDATE lands, `reviewerId` is
          // null and nothing else anywhere records that this person held the
          // case.
          reviewerId: { old: result.releasedHolderId ?? null, new: null },
        },
      })
    }

    return transitionResponse(result)
  } catch (error) {
    return transitionFailed('release', reviewId, error)
  }
}

import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { claimReview } from '@/lib/reviews/transitions'
import {
  staffUserIdFrom,
  transitionFailed,
  transitionResponse,
  unauthorized,
} from '@/lib/reviews/transition-response'

/**
 * A reviewer takes a waiting case.
 *
 * There is no body. Who is claiming comes from the session and nothing else,
 * the same rule POST /api/chatrestore/request-review follows at the member's
 * end: a reviewerId a client could send is a reviewerId a client could send
 * somebody else's.
 *
 * Idempotent-by-refusal rather than idempotent: pressing claim twice gives a
 * 200 and then a 409, because the second press is indistinguishable from
 * another reviewer's first and the queue has to be able to tell them apart.
 */
export async function POST(
  _req: Request,
  { params }: { params: Promise<{ reviewId: string }> }
) {
  const { reviewId } = await params

  try {
    const session = await getServerSession(authOptions)
    const staffUserId = staffUserIdFrom(session)
    if (!staffUserId) return unauthorized()

    return transitionResponse(await claimReview({ reviewId, reviewerId: staffUserId }))
  } catch (error) {
    return transitionFailed('claim', reviewId, error)
  }
}

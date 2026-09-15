import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { FEEDBACK_MAX_LENGTH, completeReview } from '@/lib/reviews/transitions'
import {
  staffUserIdFrom,
  transitionFailed,
  transitionResponse,
  unauthorized,
} from '@/lib/reviews/transition-response'

/**
 * The reviewer holding a case writes the answer and closes it.
 *
 * This replaces POST /api/admin/reviews, which completed a case by id from the
 * body and stamped `claimedAt` and `reviewerId` as it went. That was coherent
 * only while nothing could claim -- under it the moment a case was claimed
 * genuinely was the moment it was answered. It is not coherent beside a claim
 * route, and `@/lib/reviews/status` says so directly: PENDING may not become
 * COMPLETED, because a case that goes from asked to answered was never read by
 * anybody.
 */

const BodySchema = z.object({
  /**
   * What the reviewer tells the member. Trimmed before it is measured so that a
   * body of spaces is refused as empty rather than stored as an answer.
   */
  reviewerFeedback: z.string().trim().min(1).max(FEEDBACK_MAX_LENGTH),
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
          error: `A completed review needs written feedback of 1 to ${FEEDBACK_MAX_LENGTH} characters.`,
        },
        { status: 400 }
      )
    }

    return transitionResponse(
      await completeReview({
        reviewId,
        reviewerId: staffUserId,
        feedback: parsed.data.reviewerFeedback,
      })
    )
  } catch (error) {
    return transitionFailed('complete', reviewId, error)
  }
}

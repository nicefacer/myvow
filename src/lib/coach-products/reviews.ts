/**
 * Product reviews and the denormalised rating aggregate.
 *
 * One review per user per product (a second submission updates the first). The
 * product's ratingAverage / ratingCount are recomputed in the same transaction
 * over the reviews that are visible (not REJECTED), so the number on the card
 * always matches the reviews on the page.
 */

import { prisma } from '@/lib/prisma'
import type { Prisma, CoachProductReview } from '@prisma/client'

export interface ReviewInput {
  overall: number
  communication: number
  knowledge: number
  helpfulness: number
  wouldRecommend: boolean
  comment: string
}

/** Raised when a rating dimension is outside 1–5. */
export class ReviewValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ReviewValidationError'
  }
}

function assertDimension(name: string, value: number) {
  if (!Number.isInteger(value) || value < 1 || value > 5) {
    throw new ReviewValidationError(`${name} must be a whole number from 1 to 5.`)
  }
}

/**
 * Recompute a product's ratingAverage / ratingCount from its visible reviews.
 * Runs inside a caller's transaction so the aggregate can never drift from the
 * rows it summarises. "Visible" excludes REJECTED; the average is of `overall`.
 */
export async function recomputeProductRating(
  tx: Prisma.TransactionClient,
  productId: string
): Promise<void> {
  const agg = await tx.coachProductReview.aggregate({
    where: { productId, moderationStatus: { not: 'REJECTED' } },
    _avg: { overall: true },
    _count: { _all: true },
  })
  await tx.coachProduct.update({
    where: { id: productId },
    data: {
      ratingAverage: agg._avg.overall ?? 0,
      ratingCount: agg._count._all,
    },
  })
}

/**
 * Write (or update) a member's review of a product and recompute the aggregate.
 * The unique [productId, userId] constraint backs the upsert, so one member can
 * revise their review but never inflate the count.
 */
export async function submitReview(
  productId: string,
  userId: string,
  input: ReviewInput
): Promise<CoachProductReview> {
  assertDimension('Overall rating', input.overall)
  assertDimension('Communication', input.communication)
  assertDimension('Knowledge', input.knowledge)
  assertDimension('Helpfulness', input.helpfulness)
  if (!input.comment.trim()) {
    throw new ReviewValidationError('A review needs a comment.')
  }

  return prisma.$transaction(async (tx) => {
    const review = await tx.coachProductReview.upsert({
      where: { productId_userId: { productId, userId } },
      create: {
        productId,
        userId,
        overall: input.overall,
        communication: input.communication,
        knowledge: input.knowledge,
        helpfulness: input.helpfulness,
        wouldRecommend: input.wouldRecommend,
        comment: input.comment.trim(),
      },
      update: {
        overall: input.overall,
        communication: input.communication,
        knowledge: input.knowledge,
        helpfulness: input.helpfulness,
        wouldRecommend: input.wouldRecommend,
        comment: input.comment.trim(),
      },
    })
    await recomputeProductRating(tx, productId)
    return review
  })
}

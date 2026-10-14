import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, limitWrites, parseBody, requireActor, HttpError } from '@/lib/coach-products/http'
import { submitReview } from '@/lib/coach-products/reviews'
import { prisma } from '@/lib/prisma'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ productId: string }> }

const bodySchema = z.object({
  overall: z.number().int().min(1).max(5),
  communication: z.number().int().min(1).max(5),
  knowledge: z.number().int().min(1).max(5),
  helpfulness: z.number().int().min(1).max(5),
  wouldRecommend: z.boolean(),
  comment: z.string().trim().min(1).max(4000),
})

/**
 * POST /api/coach/products/[productId]/reviews — an authenticated member's
 * review of a published product. One per member (a resubmission updates it).
 * Verified-purchase gating is deferred (checkout is still mock); until then any
 * signed-in member may review a product they can see.
 */
export async function POST(req: Request, { params }: Params) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-product-reviews', 20)
    const { productId } = await params

    // Only a published product can be reviewed, and a bogus id must not leak.
    const product = await prisma.coachProduct.findFirst({
      where: { id: productId, visibility: 'PUBLISHED' },
      select: { id: true },
    })
    if (!product) throw new HttpError(404, 'Product not found.')

    const input = await parseBody(req, bodySchema)
    const review = await submitReview(productId, actor.userId, input)
    return NextResponse.json({ review }, { status: 201 })
  })
}

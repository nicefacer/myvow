import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, requireOwnerProfile, limitWrites, parseBody, requireActor, HttpError } from '@/lib/coach-products/http'
import { setVisibility } from '@/lib/coach-products/products'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ productId: string }> }

const bodySchema = z.object({
  visibility: z.enum(['DRAFT', 'PUBLISHED', 'PRIVATE']).optional(),
})

/**
 * POST /api/coach/products/[productId]/publish — set visibility. Defaults to
 * PUBLISHED, which runs the completeness check (422 if not ready). DRAFT and
 * PRIVATE just flip the flag.
 */
export async function POST(req: Request, { params }: Params) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-products')
    const { profileId } = await requireOwnerProfile()
    const { productId } = await params
    const { visibility } = await parseBody(req, bodySchema)
    const product = await setVisibility(profileId, productId, visibility ?? 'PUBLISHED')
    if (!product) throw new HttpError(404, 'Product not found.')
    return NextResponse.json({ product })
  })
}

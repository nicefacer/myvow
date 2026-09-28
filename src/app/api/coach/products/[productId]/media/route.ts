import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, requireOwnerProfile, limitWrites, parseBody, requireActor, HttpError } from '@/lib/coach-products/http'
import { attachMedia, setHeroMedia } from '@/lib/coach-products/products'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ productId: string }> }

const attachSchema = z.object({
  mediaObjectId: z.string().uuid(),
  caption: z.string().trim().max(200).nullable().optional(),
  makeHero: z.boolean().optional(),
})

/**
 * POST /api/coach/products/[productId]/media — record a completed upload as
 * product media. The upload itself goes through /api/media/uploads; this only
 * links the finished MediaObject to the product.
 */
export async function POST(req: Request, { params }: Params) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-products')
    const { profileId } = await requireOwnerProfile()
    const { productId } = await params
    const input = await parseBody(req, attachSchema)
    const row = await attachMedia(profileId, productId, {
      mediaObjectId: input.mediaObjectId,
      caption: input.caption ?? null,
    })
    if (!row) throw new HttpError(404, 'Product not found.')
    if (input.makeHero) await setHeroMedia(profileId, productId, row.id)
    return NextResponse.json({ media: row }, { status: 201 })
  })
}

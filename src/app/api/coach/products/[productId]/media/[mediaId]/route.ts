import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, requireOwnerProfile, limitWrites, parseBody, requireActor, HttpError } from '@/lib/coach-products/http'
import { removeMedia, setHeroMedia } from '@/lib/coach-products/products'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ productId: string; mediaId: string }> }

/** DELETE /api/coach/products/[productId]/media/[mediaId] — detach a product image. */
export async function DELETE(_req: Request, { params }: Params) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-products')
    const { profileId } = await requireOwnerProfile()
    const { productId, mediaId } = await params
    const ok = await removeMedia(profileId, productId, mediaId)
    if (!ok) throw new HttpError(404, 'Media not found.')
    return NextResponse.json({ ok: true })
  })
}

const patchSchema = z.object({ makeHero: z.literal(true) })

/** PATCH .../media/[mediaId] — mark this image as the hero. */
export async function PATCH(req: Request, { params }: Params) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-products')
    const { profileId } = await requireOwnerProfile()
    const { productId, mediaId } = await params
    await parseBody(req, patchSchema)
    const ok = await setHeroMedia(profileId, productId, mediaId)
    if (!ok) throw new HttpError(404, 'Media not found.')
    return NextResponse.json({ ok: true })
  })
}

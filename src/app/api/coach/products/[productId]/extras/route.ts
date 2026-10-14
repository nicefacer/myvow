import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, requireOwnerProfile, limitWrites, parseBody, requireActor, HttpError } from '@/lib/coach-products/http'
import { replaceExtras } from '@/lib/coach-products/products'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ productId: string }> }

const bodySchema = z.object({
  extras: z
    .array(
      z.object({
        title: z.string().trim().max(120),
        priceCents: z.number().int().min(0),
        currency: z.string().trim().length(3).optional(),
      })
    )
    .max(20),
})

/** PUT /api/coach/products/[productId]/extras — replace the ordered upsell list. */
export async function PUT(req: Request, { params }: Params) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-products')
    const { profileId } = await requireOwnerProfile()
    const { productId } = await params
    const { extras } = await parseBody(req, bodySchema)
    const ok = await replaceExtras(profileId, productId, extras)
    if (!ok) throw new HttpError(404, 'Product not found.')
    return NextResponse.json({ ok: true })
  })
}

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, requireOwnerProfile, limitWrites, parseBody, requireActor, HttpError } from '@/lib/coach-products/http'
import { replaceBenefits } from '@/lib/coach-products/products'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ productId: string }> }

const bodySchema = z.object({
  benefits: z.array(z.string().trim().max(200)).max(50),
})

/** PUT /api/coach/products/[productId]/benefits — replace the ordered list. */
export async function PUT(req: Request, { params }: Params) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-products')
    const { profileId } = await requireOwnerProfile()
    const { productId } = await params
    const { benefits } = await parseBody(req, bodySchema)
    const ok = await replaceBenefits(profileId, productId, benefits)
    if (!ok) throw new HttpError(404, 'Product not found.')
    return NextResponse.json({ ok: true })
  })
}

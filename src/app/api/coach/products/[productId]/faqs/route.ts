import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, requireOwnerProfile, limitWrites, parseBody, requireActor, HttpError } from '@/lib/coach-products/http'
import { replaceFaqs } from '@/lib/coach-products/products'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ productId: string }> }

const bodySchema = z.object({
  faqs: z
    .array(
      z.object({
        question: z.string().trim().max(300),
        answer: z.string().trim().max(3000),
      })
    )
    .max(50),
})

/** PUT /api/coach/products/[productId]/faqs — replace the ordered FAQ list. */
export async function PUT(req: Request, { params }: Params) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-products')
    const { profileId } = await requireOwnerProfile()
    const { productId } = await params
    const { faqs } = await parseBody(req, bodySchema)
    const ok = await replaceFaqs(profileId, productId, faqs)
    if (!ok) throw new HttpError(404, 'Product not found.')
    return NextResponse.json({ ok: true })
  })
}

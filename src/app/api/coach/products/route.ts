import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, requireOwnerProfile, limitWrites, parseBody, requireActor } from '@/lib/coach-products/http'
import { createProduct, listProducts } from '@/lib/coach-products/products'
import { PRODUCT_TYPES } from '@/lib/coach-products/enums'

export const dynamic = 'force-dynamic'

/** GET /api/coach/products — the caller's products for the dashboard list. */
export async function GET() {
  return handle(async () => {
    const { profileId } = await requireOwnerProfile()
    const products = await listProducts(profileId)
    return NextResponse.json({ products })
  })
}

const createSchema = z.object({
  productType: z.enum(PRODUCT_TYPES),
  title: z.string().trim().min(1, 'Give the product a title.').max(150),
})

/** POST /api/coach/products — create a draft. */
export async function POST(req: Request) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-products')
    const { profileId } = await requireOwnerProfile()
    const input = await parseBody(req, createSchema)
    const product = await createProduct(profileId, input)
    return NextResponse.json({ product }, { status: 201 })
  })
}

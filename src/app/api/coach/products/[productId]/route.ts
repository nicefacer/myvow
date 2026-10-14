import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, requireOwnerProfile, limitWrites, parseBody, requireActor, HttpError } from '@/lib/coach-products/http'
import { getOwnedProduct, updateProduct, deleteProduct } from '@/lib/coach-products/products'
import { DELIVERY_METHODS, PRODUCT_TYPES } from '@/lib/coach-products/enums'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ productId: string }> }

/** GET /api/coach/products/[productId] — full product with children (owner only). */
export async function GET(_req: Request, { params }: Params) {
  return handle(async () => {
    const { profileId } = await requireOwnerProfile()
    const { productId } = await params
    const product = await getOwnedProduct(profileId, productId)
    if (!product) throw new HttpError(404, 'Product not found.')
    return NextResponse.json({ product })
  })
}

const patchSchema = z
  .object({
    title: z.string().trim().min(1).max(150),
    tagline: z.string().trim().max(200).nullable(),
    category: z.string().trim().max(80).nullable(),
    subcategory: z.string().trim().max(80).nullable(),
    language: z.string().trim().max(40).nullable(),
    description: z.string().max(20000),
    productType: z.enum(PRODUCT_TYPES),
    deliveryMethods: z.array(z.enum(DELIVERY_METHODS)).max(8),
    metaTitle: z.string().trim().max(70).nullable(),
    metaDescription: z.string().trim().max(200).nullable(),
    bookingRequired: z.boolean(),
    timezone: z.string().trim().max(64).nullable(),
    workingDays: z.array(z.string().trim().max(12)).max(7),
    hoursStart: z.string().trim().max(5).nullable(),
    hoursEnd: z.string().trim().max(5).nullable(),
    heroMediaId: z.string().trim().max(64).nullable(),
  })
  .partial()

/** PATCH /api/coach/products/[productId] — scalar fields. */
export async function PATCH(req: Request, { params }: Params) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-products')
    const { profileId } = await requireOwnerProfile()
    const { productId } = await params
    const patch = await parseBody(req, patchSchema)
    const product = await updateProduct(profileId, productId, patch)
    if (!product) throw new HttpError(404, 'Product not found.')
    return NextResponse.json({ product })
  })
}

/** DELETE /api/coach/products/[productId]. */
export async function DELETE(_req: Request, { params }: Params) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-products')
    const { profileId } = await requireOwnerProfile()
    const { productId } = await params
    const ok = await deleteProduct(profileId, productId)
    if (!ok) throw new HttpError(404, 'Product not found.')
    return NextResponse.json({ ok: true })
  })
}

/**
 * POST /api/products/[slug]/submit -- a seller sends a draft listing for
 * admin review (Slice 23). Refused until a digital product has its file.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { handle, requireActor, limitWrites } from '@/lib/coach-storefront/http'
import { submitShopProduct } from '@/lib/shop/products'

export const dynamic = 'force-dynamic'

export async function POST(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'shop-products', 30)
    const { slug } = await params
    const product = await submitShopProduct({ userId: actor.userId, role: actor.role }, slug)
    return NextResponse.json({ product: { slug: product.slug, status: product.status } })
  })
}

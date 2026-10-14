/**
 * /api/products/[slug] (Slice 23).
 *   GET    a published product to anyone; an unpublished one only to an admin
 *          or its own seller. Reviews never carry the author's email.
 *   PUT    edit -- an admin any product, a seller only their own. A seller's
 *          edit to a live listing sends it back to review.
 *   DELETE archive (never a hard delete: past orders point at it).
 *
 * Before this, PUT and DELETE took no sign-in at all: anyone could rewrite any
 * product's price or status, or take it off sale.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextRequest, NextResponse } from 'next/server'
import { handle, HttpError, requireActor, limitWrites } from '@/lib/coach-storefront/http'
import { currentCourseActor } from '@/lib/course-builder/access'
import { archiveShopProduct, readShopProduct, updateShopProduct } from '@/lib/shop/products'
import { withDisplayPrices } from '@/lib/shop/display'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ slug: string }> }

export async function GET(_: NextRequest, { params }: Ctx) {
  return handle(async () => {
    const { slug } = await params
    const viewer = await currentCourseActor()
    const product = await readShopProduct(slug, viewer ? { userId: viewer.userId, role: viewer.role } : null)
    if (!product) throw new HttpError(404, 'Product not found')
    const [decorated] = await withDisplayPrices([product])
    return NextResponse.json({ product: decorated })
  })
}

export async function PUT(request: NextRequest, { params }: Ctx) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'shop-products', 60)
    const { slug } = await params
    const body = await request.json().catch(() => null)
    const product = await updateShopProduct({ userId: actor.userId, role: actor.role }, slug, body)
    return NextResponse.json({ product })
  })
}

export async function DELETE(_: NextRequest, { params }: Ctx) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'shop-products', 60)
    const { slug } = await params
    await archiveShopProduct({ userId: actor.userId, role: actor.role }, slug)
    return NextResponse.json({ message: 'Product archived' })
  })
}

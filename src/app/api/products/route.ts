/**
 * GET  /api/products -- the public shop listing. Published products only,
 *      each with its display price (product price + transaction fees).
 * POST /api/products -- list a product. A signed-in seller only (Slice 23):
 *      an admin lists for MyVow (physical or digital); a coach, staff member
 *      or ambassador lists a DIGITAL product of their own, which waits for
 *      admin approval. Before this, POST took no sign-in at all.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextRequest, NextResponse } from 'next/server'
import { rateLimitIp } from '@/lib/security/client-ip'
import { prisma } from '@/lib/prisma'
import { rateLimit } from '@/lib/rate-limit'
import { handle, requireActor, limitWrites } from '@/lib/coach-storefront/http'
import { createShopProduct } from '@/lib/shop/products'
import { withDisplayPrices } from '@/lib/shop/display'
import { withParsedListsAll } from '@/lib/shop/serialize'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const ip = rateLimitIp(request.headers)
  const { success } = rateLimit({ key: `products:${ip}`, limit: 30, windowMs: 60_000 })
  if (!success) return NextResponse.json({ error: 'Too many requests' }, { status: 429 })

  const { searchParams } = new URL(request.url)
  const page = Math.max(1, Number.parseInt(searchParams.get('page') ?? '1', 10) || 1)
  const limit = Math.min(60, Math.max(1, Number.parseInt(searchParams.get('limit') ?? '20', 10) || 20))
  const category = searchParams.get('category')
  const search = searchParams.get('search')
  const featured = searchParams.get('featured')

  const where: Record<string, unknown> = { status: 'PUBLISHED' }
  if (category) where.category = category
  if (featured === 'true') where.featured = true
  if (search) {
    where.OR = [
      { name: { contains: search, mode: 'insensitive' } },
      { description: { contains: search, mode: 'insensitive' } },
      { tags: { contains: search, mode: 'insensitive' } },
    ]
  }

  const [products, total] = await Promise.all([
    prisma.product.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.product.count({ where }),
  ])

  // withParsedListsAll decodes the `images` and `tags` columns, which are
  // stored as a JSON array and a comma-joined list. Without it every consumer
  // got a string where its `Product` type promised an array -- a broken
  // thumbnail on each card, and a crash on any product with tags. See
  // lib/shop/serialize.ts.
  const decorated = withParsedListsAll(await withDisplayPrices(products))
  return NextResponse.json({ products: decorated, total, page, totalPages: Math.ceil(total / limit) })
}

export async function POST(request: NextRequest) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'shop-products', 30)
    const body = await request.json().catch(() => null)
    const product = await createShopProduct({ userId: actor.userId, role: actor.role }, body)
    return NextResponse.json({ product }, { status: 201 })
  })
}

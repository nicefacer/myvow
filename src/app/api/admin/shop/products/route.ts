/**
 * GET /api/admin/shop/products -- every shop product, any status, with its
 * seller (MyVow or a member) for the admin catalogue (Slice 23d). The public
 * /api/products lists PUBLISHED products only.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { handle } from '@/lib/coach-storefront/http'
import { getIdentities } from '@/lib/identity'
import { withDisplayPrices } from '@/lib/shop/display'
import { requireShopAdmin } from '../admin'

export const dynamic = 'force-dynamic'

export async function GET() {
  return handle(async () => {
    await requireShopAdmin()
    const rows = await prisma.product.findMany({
      orderBy: { createdAt: 'desc' },
      take: 500,
      select: {
        id: true,
        name: true,
        slug: true,
        description: true,
        longDescription: true,
        category: true,
        price: true,
        salePrice: true,
        status: true,
        isPhysical: true,
        inventory: true,
        shippingCents: true,
        featured: true,
        proceedsTo: true,
        images: true,
        tags: true,
        sellerUserId: true,
        digitalMediaId: true,
        createdAt: true,
      },
    })
    const people = await getIdentities(rows.map((r) => r.sellerUserId).filter((id): id is string => Boolean(id)))
    const sellerName = (id: string | null) => {
      if (!id) return 'MyVow'
      const p = people.get(id)
      return p ? `${p.firstName} ${p.lastName}`.trim() || 'Seller' : 'Seller'
    }
    const products = await withDisplayPrices(rows.map((r) => ({ ...r, sellerName: sellerName(r.sellerUserId) })))
    return NextResponse.json({ products })
  })
}

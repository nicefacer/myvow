import Link from 'next/link'
import Image from 'next/image'
import { Sparkles, ShoppingCart } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { getProductRecommendations } from '@/lib/ai/agents'
import { formatCurrency } from '@/lib/utils'
import { activeShopFee } from '@/lib/shop/orders'
import { priceDisplay } from '@/lib/shop/display'
import { parseProductList } from '@/lib/shop/serialize'

/**
 * "Recommended for you" -- server component, fed by
 * getProductRecommendations(userId) in src/lib/ai/agents.ts. MVP signal set
 * is journal + community content (see agents.ts); followed friends'
 * purchases are not wired in yet since Friends does not exist (Slice 5),
 * guarded there behind a null-safe check rather than here.
 *
 * Degrades to "featured/newest" whenever the model, key or signals are
 * absent -- never renders nothing and never throws.
 */
export async function RecommendedForYou({ userId, basePath }: { userId: string; basePath: string }) {
  const recommendedIds = await getProductRecommendations(userId)

  const products =
    recommendedIds.length > 0
      ? await prisma.product.findMany({
          where: { id: { in: recommendedIds }, status: 'PUBLISHED' },
          select: { id: true, name: true, slug: true, price: true, salePrice: true, isPhysical: true, shippingCents: true, images: true },
        })
      : await prisma.product.findMany({
          where: { status: 'PUBLISHED', inventory: { gt: 0 } },
          orderBy: [{ featured: 'desc' }, { createdAt: 'desc' }],
          take: 4,
          select: { id: true, name: true, slug: true, price: true, salePrice: true, isPhysical: true, shippingCents: true, images: true },
        })

  if (products.length === 0) return null
  // Slice 23: the price shown includes transaction fees, as everywhere in the shop.
  const fee = await activeShopFee()

  return (
    <div>
      <h2 className="text-lg font-semibold text-slate-900 flex items-center gap-2 mb-3">
        <Sparkles className="w-4 h-4 text-rose-500" />
        {recommendedIds.length > 0 ? 'Recommended for you' : 'Featured'}
      </h2>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {products.map((product) => {
          // This is a server component reading the row directly, so the
          // `images` JSON column arrives undecoded and has to be parsed here.
          // Uses the shared parser rather than its own try/catch so it handles
          // the same edge cases as every other shop surface.
          const image = parseProductList(product.images)[0]
          return (
            <Link
              key={product.id}
              href={`${basePath}/shop/${product.slug}`}
              className="rounded-xl border border-slate-200 overflow-hidden hover:shadow-md transition-shadow bg-white"
            >
              <div className="aspect-square bg-gray-100 relative">
                {image ? (
                  <Image src={image} alt={product.name} fill className="object-cover" />
                ) : (
                  <div className="flex items-center justify-center h-full text-gray-400">
                    <ShoppingCart className="h-8 w-8" />
                  </div>
                )}
              </div>
              <div className="p-3">
                <p className="text-sm font-medium text-slate-900 truncate">{product.name}</p>
                <p className="text-sm font-bold text-plum-800">{formatCurrency(priceDisplay(product, fee).displayPrice)}</p>
              </div>
            </Link>
          )
        })}
      </div>
    </div>
  )
}

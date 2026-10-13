import type { Metadata } from 'next'
import Link from 'next/link'
import { ExternalLink, ShoppingCart } from 'lucide-react'
import { requireUser } from '@/lib/session'
import { SellerProducts } from '@/components/coach/shop/SellerProducts'

export const metadata: Metadata = { title: 'Shop | MyVow Coach' }
export const dynamic = 'force-dynamic'

/**
 * The coach's Shop page: two halves, as the owner described it.
 *
 * She SELLS her own digital products from here -- the system aggregates them
 * onto /shop for anyone to buy, and what they earn lands on her earnings page.
 * And she BUYS tools, which is a link to /shop rather than a second
 * browse-and-cart experience: one shop, one cart, one order pipeline.
 *
 * Replaces an AICreator stub that toasted "sent to admin for approval" without
 * sending anything anywhere.
 */
export default async function CoachShopPage() {
  await requireUser('/auth/o/login')

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-gray-900">Shop</h1>
        <p className="mt-1 max-w-2xl text-sm text-gray-500">
          Sell your own digital products in MyVow Shopping, and buy the tools you need.
        </p>
      </div>

      <SellerProducts />

      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <h2 className="mb-1 flex items-center gap-2 font-semibold text-lg text-mv-plum">
          <ShoppingCart className="h-5 w-5 text-mv-rose" />
          Shop for yourself
        </h2>
        <p className="mb-4 max-w-2xl text-sm text-slate-500">
          Books, devotionals, worksheets and courses from MyVow and from other coaches. You buy
          there the same way everybody else does &mdash; one shop, one cart, one order history, so
          nothing can fall out of step with it.
        </p>
        <Link
          href="/shop"
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-5 py-2.5 text-sm font-medium text-mv-plum hover:bg-mv-mist"
        >
          Browse MyVow Shopping <ExternalLink className="h-3.5 w-3.5" />
        </Link>
      </section>
    </div>
  )
}

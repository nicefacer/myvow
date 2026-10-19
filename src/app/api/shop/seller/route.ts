/**
 * GET /api/shop/seller -- the signed-in seller's own shop: balance, listings
 * and sales (Slice 23). Multi-tenant by construction: every query is scoped
 * to the caller's user id; there is no parameter that names another seller.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { handle, HttpError, requireActor } from '@/lib/coach-storefront/http'
import { canSellInShop } from '@/lib/shop/products'
import { listSellerProducts, listSellerSales, sellerBalance } from '@/lib/shop/ledger'
import { listPayouts, payoutDestination } from '@/lib/shop/payouts'
import { buildPayoutsView } from '@/lib/money/payouts-view'

export const dynamic = 'force-dynamic'

export async function GET() {
  return handle(async () => {
    const actor = await requireActor()
    const now = new Date()
    if (!canSellInShop(actor.role)) throw new HttpError(403, 'Your account cannot sell in the shop.')
    const [balance, products, sales, destination, payouts] = await Promise.all([
      sellerBalance(actor.userId),
      listSellerProducts(actor.userId),
      listSellerSales(actor.userId),
      payoutDestination(actor.userId),
      listPayouts(actor.userId),
    ])
    return NextResponse.json({
      balance,
      products,
      sales,
      // Shared with GET /api/wallet, and carries the withdrawal window. Never the account id itself.
      payouts: buildPayoutsView(destination, payouts, now),
    })
  })
}

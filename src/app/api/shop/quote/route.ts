/**
 * POST /api/shop/quote -- what a cart will cost, priced on the server
 * (Slice 23, Model A): product prices, shipping, transaction fees (admin fee +
 * processing) and the total before tax. The cart shows this breakdown, so
 * what the buyer sees is exactly what checkout will charge. Any price the
 * browser sends is ignored.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { rateLimitIp } from '@/lib/security/client-ip'
import { rateLimit } from '@/lib/rate-limit'
import { CourseBuilderError } from '@/lib/course-builder/errors'
import { parseCartItems, priceCart, stripeTaxEnabled } from '@/lib/shop/orders'

export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  const ip = rateLimitIp(req.headers)
  if (!rateLimit({ key: `shop-quote:${ip}`, limit: 60, windowMs: 60_000 }).success) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 })
  }
  try {
    const body = (await req.json().catch(() => null)) as { items?: unknown } | null
    const cart = await priceCart(parseCartItems(body?.items))
    const names = new Map(cart.products.map((p) => [p.id, p.name]))
    const q = cart.quote
    const d = (cents: number) => cents / 100
    return NextResponse.json({
      lines: q.lines.map((l) => ({
        productId: l.productId,
        name: names.get(l.productId) ?? 'Item',
        quantity: l.quantity,
        unitPrice: d(l.unitPriceCents),
        lineTotal: d(l.productCents),
      })),
      products: d(q.productsCents),
      shipping: d(q.shippingCents),
      adminFee: d(q.adminFeeCents),
      processingFee: d(q.processingFeeCents),
      transactionFees: d(q.transactionFeesCents),
      total: d(q.totalCents),
      taxAddedAtCheckout: stripeTaxEnabled(),
      needsSignIn: cart.hasDigital,
    })
  } catch (err) {
    if (err instanceof CourseBuilderError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('[shop/quote] failed', err instanceof Error ? err.name : typeof err)
    return NextResponse.json({ error: 'Could not price your cart.' }, { status: 500 })
  }
}

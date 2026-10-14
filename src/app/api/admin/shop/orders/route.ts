/** GET /api/admin/shop/orders -- paid and refunded shop orders for fulfilment and refunds (Slice 23d). */
import { NextResponse } from 'next/server'
import { handle } from '@/lib/coach-storefront/http'
import { listShopOrders } from '@/lib/shop/admin-orders'
import { requireShopAdmin } from '../admin'

export const dynamic = 'force-dynamic'

export async function GET() {
  return handle(async () => {
    await requireShopAdmin()
    return NextResponse.json({ orders: await listShopOrders() })
  })
}

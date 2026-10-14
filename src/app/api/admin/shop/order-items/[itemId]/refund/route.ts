/**
 * POST /api/admin/shop/order-items/[itemId]/refund -- refund one order line:
 * the product price only (owner decision; transaction fees are kept), taken
 * back from the line's seller. Idempotent (Slice 23d).
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { handle, limitWrites } from '@/lib/coach-storefront/http'
import { liveRefundStripe, refundLine } from '@/lib/shop/admin-orders'
import { requireShopAdmin } from '../../../admin'

export const dynamic = 'force-dynamic'

export async function POST(_req: Request, { params }: { params: Promise<{ itemId: string }> }) {
  return handle(async () => {
    const actor = await requireShopAdmin()
    limitWrites(actor, 'shop-admin-refunds', 30)
    const { itemId } = await params
    return NextResponse.json(await refundLine(itemId, await liveRefundStripe()))
  })
}

/**
 * POST /api/admin/coach-product-orders/[orderId]/refund -- an administrator
 * refunds a coach-product order (Slice 22c). Before payout a plain refund;
 * after it, the refund plus a reversal of the coach's transfer. Idempotent.
 *
 * The same role rule as a course refund (isCourseModerator), so one set of
 * people can refund either kind of coach sale.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { handle, HttpError, requireActor, limitWrites } from '@/lib/coach-storefront/http'
import { isCourseModerator } from '@/lib/course-builder/permissions'
import { liveStripe, refundOrder } from '@/lib/coach-products/orders'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ orderId: string }> }

export async function POST(_req: Request, ctx: Ctx) {
  return handle(async () => {
    const actor = await requireActor()
    if (!isCourseModerator(actor.role)) throw new HttpError(403, 'Only administrators can refund an order.')
    limitWrites(actor, 'coach-product-refunds', 20)
    const { orderId } = await ctx.params
    return NextResponse.json(await refundOrder(orderId, await liveStripe()))
  })
}

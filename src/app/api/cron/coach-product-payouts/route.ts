import { NextResponse } from 'next/server'
import { liveStripe, runProductOrderSweep } from '@/lib/coach-products/orders'
import { liveStripe as liveCourseStripe, settleDueCourseSales } from '@/lib/course-builder/sales'
import { handle, HttpError, isCronAuthorized } from '@/lib/course-builder/http'

export const maxDuration = 300

/**
 * Accepts coach-product deliveries the buyer never answered
 * (COACH_PRODUCT_ACCEPTANCE_DAYS), then credits each coach's wallet with their
 * share of accepted orders whose refund hold (COACH_PRODUCT_PAYOUT_HOLD_DAYS)
 * has passed. It then releases paid course sales into the wallet the same way
 * (settleDueCourseSales): there is no separate course cron. Idempotent per
 * order and per sale; returns counts only. Scheduled by
 * deploy/systemd/myvow-cron-coach-product-payouts.timer.
 */
export async function POST(req: Request) {
  return handle(async () => {
    if (!isCronAuthorized(req)) throw new HttpError(401, 'Unauthorized')
    const products = await runProductOrderSweep(await liveStripe())
    const courses = await settleDueCourseSales(await liveCourseStripe())
    return NextResponse.json({ ...products, courses })
  })
}

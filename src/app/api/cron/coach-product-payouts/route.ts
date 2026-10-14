import { NextResponse } from 'next/server'
import { liveStripe, runProductOrderSweep } from '@/lib/coach-products/orders'
import { handle, HttpError, isCronAuthorized } from '@/lib/course-builder/http'

export const maxDuration = 300

/**
 * Accepts coach-product deliveries the buyer never answered
 * (COACH_PRODUCT_ACCEPTANCE_DAYS), then transfers each coach's share of
 * accepted orders whose refund hold (COACH_PRODUCT_PAYOUT_HOLD_DAYS) has
 * passed. Idempotent per order; returns counts only. Scheduled by
 * deploy/systemd/myvow-cron-coach-product-payouts.timer.
 */
export async function POST(req: Request) {
  return handle(async () => {
    if (!isCronAuthorized(req)) throw new HttpError(401, 'Unauthorized')
    return NextResponse.json(await runProductOrderSweep(await liveStripe()))
  })
}

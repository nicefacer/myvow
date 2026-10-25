import { NextResponse } from 'next/server'
import { retryQueuedVerifications } from '@/lib/money/verification'
import { livePayoutStripe } from '@/lib/shop/payouts'
import { handle, HttpError, constantTimeEqual } from '@/lib/course-builder/http'

export const maxDuration = 300

/**
 * The retry sweep for the automatic Stripe check (decision D4 step 2).
 *
 * A withdrawal request runs its own check on the way in, but the balance is
 * already debited by then, so a Stripe outage leaves the payout REQUESTED with
 * its reason recorded and nothing else to move it. The Friday run only ever
 * looks at AUTHORISED payouts, so without this the seller's money would sit
 * debited, unverifiable and unauthorisable until somebody read the admin queue.
 * This also covers every payout queued by a path with no request behind it (the
 * dormancy sweep).
 *
 * Hourly rather than daily on purpose: the withdrawal window is open from
 * Thursday 16:00 to Friday 08:00 Eastern and the Friday run follows at 08:30 or
 * 09:30, so a sweep that ran once a day would miss most of the window and cost
 * a seller a whole week. Idempotent: a payout that is already VERIFIED or past
 * it is not selected. Returns counts only, never amounts or user ids. Scheduled
 * by deploy/systemd/myvow-cron-payout-verification.timer.
 */
export async function POST(req: Request) {
  return handle(async () => {
    const secret = process.env.CRON_SECRET
    if (!secret || !constantTimeEqual(req.headers.get('authorization') ?? '', `Bearer ${secret}`)) {
      throw new HttpError(401, 'Unauthorized')
    }
    return NextResponse.json(await retryQueuedVerifications(await livePayoutStripe()))
  })
}

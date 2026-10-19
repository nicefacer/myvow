import { NextResponse } from 'next/server'
import { sweepDormantBalances } from '@/lib/money/below-floor'
import { handle, HttpError, constantTimeEqual } from '@/lib/course-builder/http'

export const maxDuration = 300

/**
 * The dormancy sweep: sends a notice to every seller whose wallet has sat
 * untouched, and queues the balance for payout once a recorded notice is old
 * enough (see src/lib/money/below-floor.ts). The queued payout is an ordinary
 * REQUESTED one, so it still needs the Stripe check and a named administrator.
 * Idempotent: a repeated call sends no second notice and queues nothing twice.
 * This is the caller that never passes sellerUserIds, so it covers every
 * seller. Returns counts only, never amounts or user ids. Scheduled by
 * deploy/systemd/myvow-cron-dormant-balances.timer.
 */
export async function POST(req: Request) {
  return handle(async () => {
    const secret = process.env.CRON_SECRET
    if (!secret || !constantTimeEqual(req.headers.get('authorization') ?? '', `Bearer ${secret}`)) {
      throw new HttpError(401, 'Unauthorized')
    }
    return NextResponse.json(await sweepDormantBalances())
  })
}

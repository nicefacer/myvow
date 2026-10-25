import { NextResponse } from 'next/server'
import { runFridaySettlement } from '@/lib/money/friday-run'
import { livePayoutStripe } from '@/lib/shop/payouts'
import { handle, HttpError, constantTimeEqual } from '@/lib/course-builder/http'

export const maxDuration = 300

/**
 * The Friday run: settles refunds, then transfers every AUTHORISED withdrawal
 * in the order it was requested (see src/lib/money/friday-run.ts). Idempotent
 * per payout, so a repeated call pays nobody twice. Returns counts only, never
 * amounts or user ids. Scheduled by deploy/systemd/myvow-cron-friday-settlement.timer.
 */
export async function POST(req: Request) {
  return handle(async () => {
    const secret = process.env.CRON_SECRET
    if (!secret || !constantTimeEqual(req.headers.get('authorization') ?? '', `Bearer ${secret}`)) {
      throw new HttpError(401, 'Unauthorized')
    }
    return NextResponse.json(await runFridaySettlement(await livePayoutStripe()))
  })
}

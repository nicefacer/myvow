import { NextResponse } from 'next/server'
import { liveStripe, runCoursePayouts } from '@/lib/course-builder/sales'
import { handle, HttpError, constantTimeEqual } from '@/lib/course-builder/http'

export const maxDuration = 300

/**
 * Transfers coaches' shares of course sales whose refund hold has passed.
 * Idempotent per sale; returns counts only. Scheduled by
 * deploy/systemd/myvow-cron-course-payouts.timer.
 */
export async function POST(req: Request) {
  return handle(async () => {
    const secret = process.env.CRON_SECRET
    if (!secret || !constantTimeEqual(req.headers.get('authorization') ?? '', `Bearer ${secret}`)) {
      throw new HttpError(401, 'Unauthorized')
    }
    return NextResponse.json(await runCoursePayouts(await liveStripe()))
  })
}

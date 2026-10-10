import { NextResponse } from 'next/server'
import { purgePrayerRecordings, purgeStalePendingUploads } from '@/lib/storage/media-service'
import { endAbandonedLiveSessions } from '@/lib/live/auto-end'
import { handle, HttpError, constantTimeEqual } from '@/lib/course-builder/http'

/**
 * Removes uploads that were started but never completed (or were rejected)
 * more than a day ago, from storage and from the index, and prayer-circle
 * recordings 30 days after they finish; and ends live sessions a host left
 * running. Returns counts only.
 * Scheduled by deploy/systemd/myvow-cron-media-cleanup.timer.
 */
export async function POST(req: Request) {
  return handle(async () => {
    const secret = process.env.CRON_SECRET
    if (!secret || !constantTimeEqual(req.headers.get('authorization') ?? '', `Bearer ${secret}`)) {
      throw new HttpError(401, 'Unauthorized')
    }
    const stalePending = await purgeStalePendingUploads()
    const prayerRecordings = await purgePrayerRecordings()
    const abandonedLiveSessions = await endAbandonedLiveSessions()
    return NextResponse.json({ stalePending, prayerRecordings, abandonedLiveSessions })
  })
}

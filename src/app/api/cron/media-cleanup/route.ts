import { NextResponse } from 'next/server'
import { purgePrayerRecordings, purgeStalePendingUploads } from '@/lib/storage/media-service'
import { handle, HttpError, constantTimeEqual } from '@/lib/course-builder/http'

/**
 * Removes uploads that were started but never completed (or were rejected)
 * more than a day ago, from storage and from the index, and prayer-circle
 * recordings 30 days after they finish. Returns counts only.
 * Scheduled by deploy/systemd/myvow-cron-media-cleanup.timer.
 */
export async function POST(req: Request) {
  return handle(async () => {
    const secret = process.env.CRON_SECRET
    if (!secret || !constantTimeEqual(req.headers.get('authorization') ?? '', `Bearer ${secret}`)) {
      throw new HttpError(401, 'Unauthorized')
    }
    const pending = await purgeStalePendingUploads()
    const prayerRecordings = await purgePrayerRecordings()
    return NextResponse.json({ ...pending, prayerRecordings })
  })
}

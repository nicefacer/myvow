import { NextResponse } from 'next/server'
import { currentUserId } from '@/lib/prayer/route-user'
import { startSession } from '@/lib/prayer/sessions'
import { isEgressConfigured } from '@/lib/livekit/egress'
import { startPrayerRecording } from '@/lib/prayer/egress'

/** POST start -- circle leader only (404 for anyone else). */
export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string; sessionId: string }> }
) {
  const { id, sessionId } = await params
  const userId = await currentUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const result = await startSession(sessionId, userId, id)
  if (!result.ok) {
    if (result.reason === 'bad_state') {
      return NextResponse.json({ error: 'This session cannot be changed from its current state.' }, { status: 409 })
    }
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }
  // Leader opted in to recording: start egress. Never fail the start -- a
  // session that cannot be recorded simply runs unrecorded.
  if (result.session.recordRequested && isEgressConfigured()) {
    try {
      await startPrayerRecording(result.session)
    } catch (e) {
      console.warn('[prayer-egress] start failed', e instanceof Error ? e.message : e)
    }
  }
  return NextResponse.json({ session: result.session })
}

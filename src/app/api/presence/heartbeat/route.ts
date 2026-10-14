import { NextResponse } from 'next/server'
import { handle, limitWrites, requireActor } from '@/lib/course-builder/http'
import { touchPresence } from '@/lib/presence/presence'

export const dynamic = 'force-dynamic'

/**
 * Records that the caller is active. Called on an interval by an open
 * dashboard tab.
 *
 * A heartbeat only ever records the CALLER -- there is no body and no user id
 * to supply, so one account can never mark another as online.
 */
export async function POST() {
  return handle(async () => {
    const actor = await requireActor()
    // The client beats every 30 seconds; 10 a minute leaves a wide margin
    // while stopping one account hammering a single hot user_presence row.
    limitWrites(actor, 'presence', 10)
    await touchPresence(actor.userId)
    return NextResponse.json({ ok: true })
  })
}

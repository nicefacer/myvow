import { NextResponse } from 'next/server'
import { handle, requireActor } from '@/lib/course-builder/http'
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
    await touchPresence(actor.userId)
    return NextResponse.json({ ok: true })
  })
}

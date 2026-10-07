import { NextResponse } from 'next/server'
import { handle, requireCoach } from '@/lib/coach/schedule-http'
import { coachClients } from '@/lib/coach/clients'

export const dynamic = 'force-dynamic'

/** The coach's engaged clients (public pen names only), for the appointment picker. */
export async function GET() {
  return handle(async () => {
    const actor = await requireCoach()
    return NextResponse.json({ clients: await coachClients(actor.userId) })
  })
}

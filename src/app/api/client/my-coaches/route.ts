import { NextResponse } from 'next/server'
import { handle, requireActor } from '@/lib/course-builder/http'
import { myCoaches } from '@/lib/coach/my-coaches'

export const dynamic = 'force-dynamic'

/**
 * GET /api/client/my-coaches
 *
 * The coaches the signed-in client has paid/engaged (paid booking, counseling
 * session, or course enrolment). Public coach identity only.
 */
export async function GET() {
  return handle(async () => {
    const actor = await requireActor()
    return NextResponse.json({ coaches: await myCoaches(actor.userId) })
  })
}

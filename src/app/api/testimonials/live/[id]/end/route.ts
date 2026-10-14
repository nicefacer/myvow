import { NextResponse } from 'next/server'
import { currentTestimonialUserId } from '@/lib/testimonials/route-user'
import { endSession } from '@/lib/testimonials/live-sessions'
import { stopSessionRecording } from '@/lib/testimonials/egress'
import { prisma } from '@/lib/prisma'

/** POST end -- the session's host only (404 for anyone else). */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const userId = await currentTestimonialUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const result = await endSession(id, userId)
  if (!result.ok) {
    if (result.reason === 'bad_state') {
      return NextResponse.json({ error: 'This session cannot be changed from its current state.' }, { status: 409 })
    }
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  // Best-effort: stop the recording so egress finalizes; never fail the end.
  try {
    const full = await prisma.testimonialLiveSession.findUnique({ where: { id }, select: { egressId: true } })
    if (full?.egressId) await stopSessionRecording(full)
  } catch (e) {
    console.warn('[egress] stop failed:', e instanceof Error ? e.message : e)
  }
  return NextResponse.json({ session: result.session })
}

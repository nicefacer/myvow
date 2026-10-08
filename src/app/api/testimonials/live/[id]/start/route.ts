import { NextResponse } from 'next/server'
import { currentTestimonialUserId } from '@/lib/testimonials/route-user'
import { startSession } from '@/lib/testimonials/live-sessions'
import { isEgressConfigured, startSessionRecording } from '@/lib/testimonials/egress'
import { prisma } from '@/lib/prisma'

/** POST start -- the session's host only (404 for anyone else). */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const userId = await currentTestimonialUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const result = await startSession(id, userId)
  if (!result.ok) {
    if (result.reason === 'bad_state') {
      return NextResponse.json({ error: 'This session cannot be changed from its current state.' }, { status: 409 })
    }
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  // Best-effort recording: a failure here must never fail the lifecycle.
  try {
    const full = await prisma.testimonialLiveSession.findUnique({ where: { id } })
    if (full?.recordRequested && isEgressConfigured()) await startSessionRecording(full)
  } catch (e) {
    console.warn('[egress] start failed:', e instanceof Error ? e.message : e)
  }
  return NextResponse.json({ session: result.session })
}

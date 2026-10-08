import { NextResponse } from 'next/server'
import { currentTestimonialUserId } from '@/lib/testimonials/route-user'
import { startSession } from '@/lib/testimonials/live-sessions'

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
  return NextResponse.json({ session: result.session })
}

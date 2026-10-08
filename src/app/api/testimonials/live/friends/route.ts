import { NextResponse } from 'next/server'
import { currentTestimonialUserId } from '@/lib/testimonials/route-user'
import { listInvitableFriends } from '@/lib/testimonials/live-sessions'

/**
 * GET the caller's mutual friends (follow in both directions, no block either
 * way) for the live-testimonial invite picker. These are exactly the people the
 * invite route will accept. Public display names only.
 */
export async function GET() {
  const userId = await currentTestimonialUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return NextResponse.json({ friends: await listInvitableFriends(userId) })
}

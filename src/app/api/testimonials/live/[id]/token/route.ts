import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { isBlockedEither } from '@/lib/social/block'
import { isLiveKitConfigured, createAccessToken } from '@/lib/livekit/livekit'
import { currentTestimonialUserId } from '@/lib/testimonials/route-user'
import { canWatch } from '@/lib/testimonials/live-sessions'

/**
 * GET a short-lived LiveKit token for a LIVE testimonial session. Only the host
 * (who may publish) and invited watchers (subscribe-only) get one. Unknown
 * sessions, non-LIVE sessions, uninvited users and blocked invitees all look
 * the same (404) so nothing can be probed.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const userId = await currentTestimonialUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const session = await prisma.testimonialLiveSession.findUnique({
    where: { id },
    select: { id: true, hostUserId: true, status: true },
  })
  if (!session || session.status !== 'LIVE' || !(await canWatch(id, userId))) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  // Defense in depth: an invite granted before a block must not still admit the
  // invitee. The host is never blocked out of their own session.
  const isHost = userId === session.hostUserId
  if (!isHost && (await isBlockedEither(session.hostUserId, userId))) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  if (!isLiveKitConfigured()) {
    return NextResponse.json({ error: 'Live video is not configured' }, { status: 503 })
  }

  // Public display name only; never the legal name or email.
  const profile = await prisma.user.findUnique({ where: { id: userId }, select: { displayName: true } })
  const name = profile?.displayName?.trim() || 'A MyVow member'

  const token = await createAccessToken({
    room: `testimonial-${id}`,
    identity: userId,
    name,
    canPublish: isHost,
  })
  return NextResponse.json({ url: process.env.LIVEKIT_URL, token })
}

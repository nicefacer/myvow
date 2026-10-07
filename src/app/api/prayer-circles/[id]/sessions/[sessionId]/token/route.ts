import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireFeature } from '@/lib/plans'
import { getIdentity } from '@/lib/identity'
import { isLiveKitConfigured, createAccessToken } from '@/lib/livekit/livekit'
import { currentUserId } from '@/lib/prayer/route-user'

/**
 * GET a short-lived LiveKit token for a LIVE session -- circle members only.
 * Non-members, unknown circles/sessions and sessions that are not LIVE all
 * look the same (404) so nothing can be probed.
 */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string; sessionId: string }> }
) {
  const { id, sessionId } = await params
  const userId = await currentUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const gate = await requireFeature(userId, 'prayer_circles')
  if (!gate.ok) return NextResponse.json(gate, { status: gate.status })

  const membership = await prisma.prayerCircleMembership.findUnique({
    where: { circleId_userId: { circleId: id, userId } },
    select: { id: true },
  })
  if (!membership) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const live = await prisma.prayerCircleSession.findFirst({
    where: { id: sessionId, circleId: id, status: 'LIVE' },
    select: { id: true },
  })
  if (!live) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  if (!isLiveKitConfigured()) {
    return NextResponse.json({ error: 'Live video is not configured' }, { status: 503 })
  }

  // Public display name only; never the legal name or email.
  const profile = await prisma.user.findUnique({ where: { id: userId }, select: { displayName: true } })
  const name = profile?.displayName || (await getIdentity(userId))?.firstName || 'A member'

  const token = await createAccessToken({
    room: `prayer-${sessionId}`,
    identity: userId,
    name,
    canPublish: true,
  })
  return NextResponse.json({ url: process.env.LIVEKIT_URL, token })
}

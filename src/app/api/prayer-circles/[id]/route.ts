import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { requireFeature } from '@/lib/plans'
import { getIdentities } from '@/lib/identity'
import { CIRCLE_MEMBER_CAP } from '@/lib/prayer/rewards'

/** GET the circle's own feed -- private to joined members only, Miracle-gated. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const gate = await requireFeature(user.id, 'prayer_circles')
  if (!gate.ok) return NextResponse.json(gate, { status: gate.status })

  const membership = await prisma.prayerCircleMembership.findUnique({
    where: { circleId_userId: { circleId: id, userId: user.id } },
  })

  const circle = await prisma.prayerCircle.findUnique({
    where: { id },
    include: {
      leader: { select: { displayName: true } },
      posts: { orderBy: { createdAt: 'desc' }, take: 100 },
      _count: { select: { memberships: true } },
    },
  })
  // The leader is modeled separately from memberships and may have no row.
  const isLeader = !!circle && circle.leaderUserId === user.id
  if (!membership && !isLeader) {
    return NextResponse.json({ error: 'Join this circle to see its posts.' }, { status: 403 })
  }
  if (!circle) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  // Sessions in the last 30 days, plus anything still SCHEDULED or LIVE.
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
  const sessions = await prisma.prayerCircleSession.findMany({
    where: { circleId: id, OR: [{ scheduledAt: { gte: since } }, { status: { in: ['SCHEDULED', 'LIVE'] } }] },
    orderBy: { scheduledAt: 'desc' },
    take: 50,
    select: { id: true, scheduledAt: true, status: true, startedAt: true, endedAt: true, recordingMediaId: true, recordedAt: true },
  })

  const identities = await getIdentities(circle.posts.map((p) => p.authorId))

  return NextResponse.json({
    circle: {
      id: circle.id,
      name: circle.name,
      description: circle.description,
      leaderName: circle.leader?.displayName ?? 'MyVow team',
      isLeader,
      memberCount: circle._count.memberships,
      memberCap: CIRCLE_MEMBER_CAP,
      sessions,
      posts: circle.posts.map((p) => ({
        id: p.id,
        content: p.content,
        createdAt: p.createdAt,
        authorFirstName: identities.get(p.authorId)?.firstName ?? 'A member',
      })),
    },
  })
}

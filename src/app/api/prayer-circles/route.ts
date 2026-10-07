import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { requireFeature } from '@/lib/plans'

/**
 * GET /api/prayer-circles -- the directory of published, vetted circles
 * (Miracle Mirror only, gated via plans.ts's 'prayer_circles' feature -- a
 * non-Miracle caller gets the 402-style gate result the client already
 * knows how to render as an Upgrade nudge).
 */
export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const gate = await requireFeature(user.id, 'prayer_circles')
  if (!gate.ok) return NextResponse.json(gate, { status: gate.status })

  const [circles, myMemberships] = await Promise.all([
    prisma.prayerCircle.findMany({
      where: { isPublished: true },
      orderBy: { createdAt: 'desc' },
      include: {
        leader: { select: { displayName: true } },
        _count: { select: { memberships: true } },
      },
    }),
    prisma.prayerCircleMembership.findMany({ where: { userId: user.id }, select: { circleId: true } }),
  ])

  const myCircleIds = new Set(myMemberships.map((m) => m.circleId))

  return NextResponse.json({
    circles: circles.map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description,
      leaderName: c.leader?.displayName ?? 'MyVow team',
      memberCount: c._count.memberships,
      isMember: myCircleIds.has(c.id) || c.leaderUserId === user.id,
    })),
  })
}

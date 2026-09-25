import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { requireFeature } from '@/lib/plans'
import { getIdentities } from '@/lib/identity'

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
  if (!membership) {
    return NextResponse.json({ error: 'Join this circle to see its posts.' }, { status: 403 })
  }

  const circle = await prisma.prayerCircle.findUnique({
    where: { id },
    include: {
      leader: { select: { displayName: true } },
      posts: { orderBy: { createdAt: 'desc' }, take: 100 },
    },
  })
  if (!circle) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const identities = await getIdentities(circle.posts.map((p) => p.authorId))

  return NextResponse.json({
    circle: {
      id: circle.id,
      name: circle.name,
      description: circle.description,
      leaderName: circle.leader?.displayName ?? 'MyVow team',
      posts: circle.posts.map((p) => ({
        id: p.id,
        content: p.content,
        createdAt: p.createdAt,
        authorFirstName: identities.get(p.authorId)?.firstName ?? 'A member',
      })),
    },
  })
}

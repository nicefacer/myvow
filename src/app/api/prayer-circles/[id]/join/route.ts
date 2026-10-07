import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { requireFeature } from '@/lib/plans'
import { awardCircleLeaderBadge, CIRCLE_MEMBER_CAP } from '@/lib/prayer/rewards'

/** POST joins, DELETE leaves. Both Miracle-gated. */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const gate = await requireFeature(user.id, 'prayer_circles')
  if (!gate.ok) return NextResponse.json(gate, { status: gate.status })

  const circle = await prisma.prayerCircle.findUnique({ where: { id }, select: { id: true, isPublished: true } })
  if (!circle || !circle.isPublished) return NextResponse.json({ error: 'Circle not found' }, { status: 404 })

  // Cap check + insert in one transaction. The circle row is locked first so
  // two simultaneous joins on a 99-member circle cannot both slip in.
  const outcome = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM prayer_circles WHERE id = ${id} FOR UPDATE`
    const existing = await tx.prayerCircleMembership.findUnique({
      where: { circleId_userId: { circleId: id, userId: user.id } },
      select: { id: true },
    })
    if (existing) return { full: false, created: false, members: 0 }
    const members = await tx.prayerCircleMembership.count({ where: { circleId: id } })
    if (members >= CIRCLE_MEMBER_CAP) return { full: true, created: false, members }
    await tx.prayerCircleMembership.create({ data: { circleId: id, userId: user.id } })
    return { full: false, created: true, members: members + 1 }
  })

  if (outcome.full) {
    return NextResponse.json({ error: `This prayer circle is full (${CIRCLE_MEMBER_CAP} members)` }, { status: 409 })
  }

  // Best-effort and never blocks the join (awardCircleLeaderBadge swallows its own errors).
  if (outcome.created && outcome.members >= CIRCLE_MEMBER_CAP) {
    await awardCircleLeaderBadge(id)
  }

  return NextResponse.json({ joined: true })
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  await prisma.prayerCircleMembership.deleteMany({ where: { circleId: id, userId: user.id } })
  return NextResponse.json({ joined: false })
}

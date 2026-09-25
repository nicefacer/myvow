import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { requireFeature } from '@/lib/plans'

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

  await prisma.prayerCircleMembership.upsert({
    where: { circleId_userId: { circleId: id, userId: user.id } },
    update: {},
    create: { circleId: id, userId: user.id },
  })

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

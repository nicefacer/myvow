import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

/** POST follows, DELETE unfollows. */
export async function POST(_req: Request, { params }: { params: Promise<{ userId: string }> }) {
  const { userId: targetId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (user.id === targetId) return NextResponse.json({ error: 'You cannot follow yourself.' }, { status: 400 })

  const target = await prisma.user.findUnique({ where: { id: targetId }, select: { id: true } })
  if (!target) return NextResponse.json({ error: 'User not found' }, { status: 404 })

  await prisma.follow.upsert({
    where: { followerId_followingId: { followerId: user.id, followingId: targetId } },
    update: {},
    create: { followerId: user.id, followingId: targetId },
  })

  return NextResponse.json({ following: true })
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ userId: string }> }) {
  const { userId: targetId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  await prisma.follow.deleteMany({ where: { followerId: user.id, followingId: targetId } })
  return NextResponse.json({ following: false })
}

import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { getIdentities } from '@/lib/identity'

/**
 * The discovery pool (Slice 5 item 3): newcomers to find and connect with.
 * MVP signal: recently-active members (by account creation) the caller
 * does not already follow. No engagement/interest ranking yet -- a
 * reasonable place to start, cheap to compute, and easy to replace with a
 * real signal later without changing the response shape.
 */
export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const following = await prisma.follow.findMany({ where: { followerId: user.id }, select: { followingId: true } })
  const excludeIds = new Set([user.id, ...following.map((f) => f.followingId)])

  const candidates = await prisma.user.findMany({
    where: { id: { notIn: [...excludeIds] }, isActive: true, deletedAt: null },
    orderBy: { createdAt: 'desc' },
    take: 20,
    select: { id: true, displayName: true, avatar: true, role: true },
  })

  const identities = await getIdentities(candidates.map((c) => c.id))

  return NextResponse.json({
    people: candidates.map((c) => ({
      id: c.id,
      firstName: identities.get(c.id)?.firstName ?? c.displayName ?? 'A member',
      avatar: c.avatar,
    })),
  })
}

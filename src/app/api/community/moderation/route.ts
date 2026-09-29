import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { pendingForModerator } from '@/lib/community/moderation'

/**
 * Task 7: the moderation queue scoped to the acting user. A room manager
 * (CovenantCommunityRoom.managerId) sees only their rooms' PENDING/REJECTED
 * items; ADMIN/SUPER_ADMIN see every room's queue. Anyone else authenticated
 * (not a manager of any room, not staff) simply gets an empty list -- this
 * route never 403s a logged-in member, since pendingForModerator() already
 * scopes correctly and there's nothing sensitive in "you have zero items".
 */
export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const actor = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true, role: true } })
  if (!actor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const items = await pendingForModerator(actor)
  return NextResponse.json({ items })
}

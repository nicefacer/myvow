import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { syncGroupParticipants } from '@/lib/groups/chat'

/** A member leaves a group. The owner cannot leave their own group -- they delete it instead. */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const membership = await prisma.groupMembership.findUnique({
    where: { groupId_userId: { groupId: id, userId: user.id } },
  })
  if (!membership) return NextResponse.json({ error: 'You are not a member of this group.' }, { status: 404 })
  if (membership.role === 'OWNER') {
    return NextResponse.json({ error: 'The owner cannot leave -- delete the group instead.' }, { status: 409 })
  }

  // Slice 15b: leaving a group removes the member from its chat conversation,
  // atomically with the membership delete.
  await prisma.$transaction(async (tx) => {
    await tx.groupMembership.delete({ where: { id: membership.id } })
    await syncGroupParticipants(id, tx)
  })
  return NextResponse.json({ left: true })
}

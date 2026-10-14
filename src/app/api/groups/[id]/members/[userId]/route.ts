/**
 * Slice 15b: the group OWNER removes a member. The membership delete and the
 * chat-participant sync run in ONE transaction, so a removed member loses chat
 * access atomically.
 *
 * Fail-closed with no oracle: a non-owner caller, a missing group, and a
 * non-member target all get the same 404.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { syncGroupParticipants } from '@/lib/groups/chat'

const notFound = () => NextResponse.json({ error: 'Not found' }, { status: 404 })

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string; userId: string }> }) {
  const { id, userId: targetUserId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const callerMembership = await prisma.groupMembership.findUnique({
    where: { groupId_userId: { groupId: id, userId: user.id } },
    select: { role: true },
  })
  if (!callerMembership || callerMembership.role !== 'OWNER') return notFound()

  const target = await prisma.groupMembership.findUnique({
    where: { groupId_userId: { groupId: id, userId: targetUserId } },
    select: { id: true, role: true },
  })
  if (!target) return notFound()
  if (target.role === 'OWNER') {
    return NextResponse.json({ error: 'The owner cannot be removed -- delete the group instead.' }, { status: 409 })
  }

  await prisma.$transaction(async (tx) => {
    await tx.groupMembership.delete({ where: { id: target.id } })
    await syncGroupParticipants(id, tx)
  })
  return NextResponse.json({ removed: true })
}

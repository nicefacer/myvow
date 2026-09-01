import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { canAdminister, membershipFor } from '@/lib/church/membership'

/**
 * Removes somebody from the roster.
 *
 * Marks REMOVED rather than deleting: the row is the record that they were
 * once affiliated, which matters if a church discount they used is ever
 * questioned.
 */
export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ churchId: string; membershipId: string }> }
) {
  const { churchId, membershipId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const actor = await membershipFor(session.user.email, churchId)
  if (!actor || actor.status !== 'ACTIVE' || !canAdminister(actor.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const target = await prisma.churchMembership.findUnique({
    where: { id: membershipId },
    select: { id: true, churchId: true, userId: true },
  })
  // Scoped to this church: an admin of one church must not be able to remove
  // somebody from another by guessing a membership id.
  if (!target || target.churchId !== churchId) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }
  if (target.userId === actor.userId) {
    return NextResponse.json(
      { error: 'You cannot remove yourself. Ask another administrator.' },
      { status: 409 }
    )
  }

  await prisma.churchMembership.update({
    where: { id: membershipId },
    data: { status: 'REMOVED', inviteToken: null },
  })

  return NextResponse.json({ ok: true })
}

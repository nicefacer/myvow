import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const membership = await prisma.churchMembership.findUnique({
    where: { inviteToken: token },
    select: { id: true, userId: true, churchId: true, status: true },
  })

  // One message for an unknown, used, or mis-addressed token, so a forwarded
  // link reveals nothing about which invitations exist.
  const invalid = NextResponse.json(
    { error: 'That invitation is no longer valid.' },
    { status: 409 }
  )
  if (!membership || membership.status !== 'INVITED') return invalid
  // The invitation was addressed to one account; it is not transferable.
  if (membership.userId !== user.id) return invalid

  await prisma.churchMembership.update({
    where: { id: membership.id },
    data: { status: 'ACTIVE', acceptedAt: new Date(), inviteToken: null },
  })

  return NextResponse.json({ churchId: membership.churchId })
}

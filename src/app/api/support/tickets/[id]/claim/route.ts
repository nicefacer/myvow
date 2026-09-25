import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

const STAFF_ROLES = ['STAFF', 'ADMIN', 'SUPER_ADMIN']

/** Staff claims an unclaimed ticket, or releases their own claim (DELETE). */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const staff = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true, role: true } })
  if (!staff || !STAFF_ROLES.includes(staff.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const ticket = await prisma.supportTicket.findUnique({ where: { id }, select: { claimedByUserId: true } })
  if (!ticket) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (ticket.claimedByUserId && ticket.claimedByUserId !== staff.id) {
    return NextResponse.json({ error: 'Already claimed by another staff member.' }, { status: 409 })
  }

  const updated = await prisma.supportTicket.update({
    where: { id },
    data: { claimedByUserId: staff.id, status: 'PENDING' },
    select: { id: true, claimedByUserId: true, status: true },
  })
  return NextResponse.json({ ticket: updated })
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const staff = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true, role: true } })
  if (!staff || !STAFF_ROLES.includes(staff.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  await prisma.supportTicket.updateMany({
    where: { id, claimedByUserId: staff.id },
    data: { claimedByUserId: null },
  })
  return NextResponse.json({ ok: true })
}

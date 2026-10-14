import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

const STAFF_ROLES = ['STAFF', 'ADMIN', 'SUPER_ADMIN']

/** Staff (or the ticket's own owner) closes a ticket. */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true, role: true } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const ticket = await prisma.supportTicket.findUnique({ where: { id }, select: { userId: true } })
  if (!ticket) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const isStaff = STAFF_ROLES.includes(user.role)
  if (!isStaff && ticket.userId !== user.id) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const updated = await prisma.supportTicket.update({
    where: { id },
    data: { status: 'CLOSED' },
    select: { id: true, status: true },
  })
  return NextResponse.json({ ticket: updated })
}

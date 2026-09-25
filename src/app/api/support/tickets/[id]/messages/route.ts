import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

const STAFF_ROLES = ['STAFF', 'ADMIN', 'SUPER_ADMIN']

const bodySchema = z.object({ body: z.string().min(1).max(5000) })

/**
 * POST /api/support/tickets/[id]/messages — the ticket's owner or a staff
 * member replies. A staff reply moves the ticket to ANSWERED; a member reply
 * on an ANSWERED/CLOSED ticket reopens it to PENDING for staff attention.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true, role: true },
  })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const ticket = await prisma.supportTicket.findUnique({
    where: { id },
    select: { id: true, userId: true, status: true },
  })
  if (!ticket) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const isStaffReply = STAFF_ROLES.includes(user.role)
  const isOwner = ticket.userId === user.id
  if (!isOwner && !isStaffReply) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'A reply cannot be empty.' }, { status: 400 })
  }

  const nextStatus = isStaffReply ? 'ANSWERED' : 'PENDING'

  const [message] = await prisma.$transaction([
    prisma.supportMessage.create({
      data: { ticketId: id, authorUserId: user.id, body: parsed.data.body, isStaff: isStaffReply },
      select: { id: true, body: true, isStaff: true, createdAt: true },
    }),
    prisma.supportTicket.update({ where: { id }, data: { status: nextStatus } }),
  ])

  return NextResponse.json({ message }, { status: 201 })
}

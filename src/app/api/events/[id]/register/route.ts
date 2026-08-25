import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const user = session.user as any
  const event = await prisma.event.findUnique({ where: { id }, include: { _count: { select: { registrations: true } } } })
  if (!event) return NextResponse.json({ error: 'Event not found' }, { status: 404 })

  if (event.capacity && event._count.registrations >= event.capacity) {
    return NextResponse.json({ error: 'Event is full' }, { status: 409 })
  }

  const existing = await prisma.eventRegistration.findUnique({
    where: { eventId_email: { eventId: id, email: user.email } },
  })
  if (existing) return NextResponse.json({ error: 'Already registered' }, { status: 409 })

  const registration = await prisma.eventRegistration.create({
    data: { eventId: id, email: user.email, name: user.name ?? `${user.firstName} ${user.lastName}` },
  })

  return NextResponse.json({ registration }, { status: 201 })
}

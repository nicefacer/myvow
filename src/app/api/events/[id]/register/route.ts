import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'

/** A ticket tier row as stored in Event.ticketTiers ([{name, price, quantity, description}]). */
type TicketTier = { name: string; price: number; quantity?: number; description?: string }

function parseTicketTiers(raw: string | null): TicketTier[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const user = session.user as any
  const event = await prisma.event.findUnique({ where: { id }, include: { _count: { select: { registrations: true } } } })
  if (!event) return NextResponse.json({ error: 'Event not found' }, { status: 404 })
  if (event.status !== 'PUBLISHED' && event.status !== 'REGISTRATION_OPEN') {
    return NextResponse.json({ error: 'This event is not open for registration' }, { status: 409 })
  }

  // Slice 25c: a member- or coach-submitted PAID event cannot sell tickets on
  // MyVow yet. Ticket money settles to the platform (event_ticket is a
  // PLATFORM kind), and there is no payout to the event's organiser, so
  // selling here would take her attendees' money with nothing owed back to her.
  // Free events, and the ministry's own events, register as before.
  if (event.submittedByUserId && !event.isFree) {
    return NextResponse.json(
      { error: 'Tickets for this event are not on sale on MyVow yet. Contact the organiser to attend.' },
      { status: 409 }
    )
  }

  if (event.capacity && event._count.registrations >= event.capacity) {
    return NextResponse.json({ error: 'Event is full' }, { status: 409 })
  }

  const existing = await prisma.eventRegistration.findUnique({
    where: { eventId_email: { eventId: id, email: user.email } },
  })
  if (existing) return NextResponse.json({ error: 'Already registered' }, { status: 409 })

  const body = await request.json().catch(() => ({}))
  const tiers = parseTicketTiers(event.ticketTiers)
  const chosenTier = tiers.find((t) => t.name === body.ticketTierName) ?? tiers[0]
  const price = event.isFree ? 0 : Number(chosenTier?.price ?? 0)

  const registration = await prisma.eventRegistration.create({
    data: {
      eventId: id,
      email: user.email,
      name: user.name ?? `${user.firstName} ${user.lastName}`,
      ticketTier: chosenTier?.name,
      amountPaid: price,
      // A free event (or a paid one with no resolvable price) confirms
      // immediately; a priced ticket waits for the Stripe checkout webhook
      // (POST /api/checkout {type:'event'}) to flip it to 'confirmed'.
      status: price > 0 ? 'pending_payment' : 'confirmed',
    },
  })

  // Only a confirmed (free, or already-paid) registration counts against
  // capacity; a pending_payment one is released back if the checkout is
  // abandoned, so it must not hold a seat yet.
  if (price === 0) {
    await prisma.event.update({ where: { id }, data: { registeredCount: { increment: 1 } } })
  }

  return NextResponse.json({ registration, requiresPayment: price > 0 }, { status: 201 })
}

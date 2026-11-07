import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { userFromSession, isAdminRole } from '@/lib/security/session-user'

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const page = parseInt(searchParams.get('page') ?? '1')
  const limit = parseInt(searchParams.get('limit') ?? '12')
  const type = searchParams.get('type')
  const upcoming = searchParams.get('upcoming')

  const where: any = { status: 'PUBLISHED' }
  // The column is `eventType`; filtering on `type` threw at the database.
  if (type) where.eventType = type
  if (upcoming === 'true') where.startDate = { gte: new Date() }

  const [events, total] = await Promise.all([
    prisma.event.findMany({
      where,
      include: { _count: { select: { registrations: true, volunteers: true } } },
      orderBy: { startDate: 'asc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.event.count({ where }),
  ])

  return NextResponse.json({ events, total, page, totalPages: Math.ceil(total / limit) })
}

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions)
  // FIXME(access): this session-only check is NOT intentional -- any signed-in
  // member passes it, whatever their role -- and it needs a real role gate. It
  // is masked today only by a separate pre-existing bug: `gallery: []` below is
  // written to a non-null String column, so every create throws before a row is
  // written. Fixing that bug without adding the gate would open event creation
  // to every member, so the two have to be fixed together.
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await request.json()
  const { title, slug, description, eventType, category, startDate, endDate, location, capacity, featuredImage, ticketTiers, isFree, status } = body

  if (!title || !slug || !startDate || !endDate) {
    return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
  }

  // No grant branch here, deliberately. The Events page only reads the public
  // listing above, so holding it needs nothing from this handler -- and treating
  // a grant as "admin" here would let its holder publish past the approval step.
  // Publishing past the approval step is decided by the role in the database,
  // not the one frozen into the session token at sign-in.
  const isAdmin = isAdminRole((await userFromSession(session))?.role)
  const finalStatus = isAdmin ? (status ?? 'DRAFT') : (status === 'DRAFT' ? 'DRAFT' : 'PENDING_APPROVAL')

  const event = await prisma.event.create({
    data: {
      title, slug, description: description ?? '', eventType: eventType ?? 'WORKSHOP',
      category: category ?? [],
      startDate: new Date(startDate),
      endDate: new Date(endDate),
      location, capacity, featuredImage, ticketTiers, isFree: isFree ?? true,
      gallery: [],
      status: finalStatus,
    } as any,
  })

  return NextResponse.json({ event }, { status: 201 })
}

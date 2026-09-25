import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { logAudit } from '@/lib/audit'
import { requireContactDetails } from '@/lib/contact-details-guard'

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const page = parseInt(searchParams.get('page') ?? '1')
  const limit = parseInt(searchParams.get('limit') ?? '20')
  const status = searchParams.get('status')
  const skill = searchParams.get('skill')

  const where: any = {}
  if (status) where.status = status
  if (skill) where.skills = { has: skill }

  const [volunteers, total] = await Promise.all([
    prisma.volunteer.findMany({
      where,
      include: {
        // Name/email revealed on demand and recorded, never listed.
        user: { select: { id: true, avatar: true } },
        _count: { select: { eventsVolunteered: true } },
      },
      orderBy: { joinedDate: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.volunteer.count({ where }),
  ])

  return NextResponse.json({ volunteers, total, page, totalPages: Math.ceil(total / limit) })
}

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const user = session.user as any
  const body = await request.json()
  const { skills, availability, interests, emergencyContact, referenceContact, hasDriverLicense, hasOwnTransport } = body

  const existing = await prisma.volunteer.findFirst({ where: { userId: user.id } })
  if (existing) return NextResponse.json({ error: 'Already registered as volunteer' }, { status: 409 })

  // An ambassador must be reachable: require contact details before enrolling.
  const gate = await requireContactDetails(user.id, { redirect: '/client/dashboard/settings' })
  if (gate) return gate

  const volunteer = await prisma.volunteer.create({
    data: {
      userId: user.id,
      skills: skills ?? [],
      availability: availability ?? {},
      interests: interests ?? [],
      trainingCompleted: [],
      certifications: [],
    } as any,
  })

  await prisma.user.update({ where: { id: user.id }, data: { role: 'VOLUNTEER' } })
  await logAudit({ userId: user.id, action: 'CREATE', entity: 'Volunteer', entityId: volunteer.id })

  return NextResponse.json({ volunteer }, { status: 201 })
}

import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { generateBeneficiaryCode } from '@/lib/utils'
import { logAudit } from '@/lib/audit'
import { adminPageActorFrom } from '@/lib/admin-pages/access'

// Both handlers used to ask only that a session exists, so any signed-in member
// could read every beneficiary and create new ones. The Beneficiaries admin page
// is the only caller, so the gate is that page's own: an administrator, or a
// staff member or ambassador an administrator has granted it. adminPageActorFrom
// reads the live role and status, so a stale token cannot carry either.
export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!(await adminPageActorFrom(session, 'beneficiaries'))) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { searchParams } = new URL(request.url)
  const page = parseInt(searchParams.get('page') ?? '1')
  const limit = parseInt(searchParams.get('limit') ?? '20')
  const search = searchParams.get('search')

  const where: any = {}
  if (search) {
    where.OR = [
      { code: { contains: search, mode: 'insensitive' } },
      { firstName: { contains: search, mode: 'insensitive' } },
      { lastName: { contains: search, mode: 'insensitive' } },
    ]
  }

  const [beneficiaries, total] = await Promise.all([
    prisma.beneficiary.findMany({
      where,
      include: {
        programs: { select: { name: true, id: true } },
        _count: { select: { services: true, caseNotes: true } },
      },
      orderBy: { intakeDate: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.beneficiary.count({ where }),
  ])

  return NextResponse.json({ beneficiaries, total, page, totalPages: Math.ceil(total / limit) })
}

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!(await adminPageActorFrom(session, 'beneficiaries'))) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const body = await request.json()
  const { firstName, lastName, email, phone, demographics, intakeSource, needsAssessment, programIds } = body

  if (!firstName || !lastName) {
    return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
  }

  const beneficiary = await prisma.beneficiary.create({
    data: {
      code: generateBeneficiaryCode(),
      firstName,
      lastName,
      email,
      phone,
      demographics,
      intakeDate: new Date(),
      intakeSource,
      needsAssessment,
      programs: programIds ? { connect: programIds.map((id: string) => ({ id })) } : undefined,
    },
  })

  await logAudit({ userId: (session.user as any).id, action: 'CREATE', entity: 'Beneficiary', entityId: beneficiary.id })

  return NextResponse.json({ beneficiary }, { status: 201 })
}

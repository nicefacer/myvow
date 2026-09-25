import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { logAudit } from '@/lib/audit'
import { sealJson } from '@/lib/payroll/crypto'

export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const user = session.user as any
  if (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { searchParams } = new URL(request.url)
  const staffId = searchParams.get('staffId')
  const status = searchParams.get('status')
  const month = searchParams.get('month')
  const year = searchParams.get('year')

  const where: any = {}
  if (staffId) where.staffId = staffId
  if (status) where.status = status
  if (month && year) {
    const start = new Date(Number(year), Number(month) - 1, 1)
    const end = new Date(Number(year), Number(month), 0)
    where.periodStart = { gte: start }
    where.periodEnd = { lte: end }
  }

  const records = await prisma.payrollRecord.findMany({
    where,
    select: {
      id: true,
      staffId: true,
      periodStart: true,
      periodEnd: true,
      grossSalary: true,
      netSalary: true,
      paymentDate: true,
      paymentMethod: true,
      status: true,
      approvedBy: true,
      notes: true,
      // Name/email revealed on demand and recorded, never listed. Only the
      // userId is carried, to key that reveal.
      staff: { select: { userId: true } },
    },
    orderBy: { periodStart: 'desc' },
  })

  return NextResponse.json({ records })
}

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const user = session.user as any
  if (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const body = await request.json()
  const { staffId, periodStart, periodEnd, grossSalary, deductions, netSalary, notes } = body

  if (!staffId || !periodStart || !periodEnd || !grossSalary || !netSalary) {
    return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
  }

  const record = await prisma.payrollRecord.create({
    data: {
      staffId,
      periodStart: new Date(periodStart),
      periodEnd: new Date(periodEnd),
      grossSalary,
      deductions: sealJson(deductions ?? {}),
      netSalary,
      approvedBy: (session.user as any).id,
      notes,
      status: 'APPROVED',
    },
  })

  await logAudit({ userId: (session.user as any).id, action: 'CREATE', entity: 'PayrollRecord', entityId: record.id })

  return NextResponse.json({ record }, { status: 201 })
}

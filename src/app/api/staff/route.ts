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

  const staff = await prisma.staff.findMany({
    select: {
      id: true,
      userId: true,
      employeeId: true,
      department: true,
      position: true,
      hireDate: true,
      salary: true,
      paymentSchedule: true,
      status: true,
      user: { select: { firstName: true, lastName: true, email: true, avatar: true } },
      payrollRecords: {
        orderBy: { periodEnd: 'desc' },
        take: 1,
        select: { id: true, periodStart: true, periodEnd: true, grossSalary: true, netSalary: true, status: true, paymentDate: true },
      },
    },
    orderBy: { user: { firstName: 'asc' } },
  })

  return NextResponse.json({ staff })
}

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const user = session.user as any
  if (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const body = await request.json()
  const { userId, employeeId, department, position, hireDate, salary, paymentSchedule, taxInfo, bankAccount } = body

  if (!userId || !employeeId || !department || !position || !salary) {
    return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
  }

  // Mark user as staff
  await prisma.user.update({ where: { id: userId }, data: { isStaff: true, role: 'STAFF' } })

  const staff = await prisma.staff.create({
    data: {
      userId, employeeId, department, position,
      hireDate: hireDate ? new Date(hireDate) : new Date(),
      salary, paymentSchedule: paymentSchedule ?? 'MONTHLY',
      taxInfo: taxInfo != null ? sealJson(taxInfo) : null,
      bankAccount: bankAccount != null ? sealJson(bankAccount) : null,
    },
  })

  await logAudit({ userId: (session.user as any).id, action: 'CREATE', entity: 'Staff', entityId: staff.id })

  return NextResponse.json({ staff }, { status: 201 })
}

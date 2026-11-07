import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { userFromSession, isAdminRole } from '@/lib/security/session-user'
import { prisma } from '@/lib/prisma'
import { logAudit } from '@/lib/audit'
import { sealJson } from '@/lib/payroll/crypto'
import { requireContactDetails } from '@/lib/contact-details-guard'

export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // Role from the database, not the session token: see src/lib/security/session-user.ts.
  const user = await userFromSession(session)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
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
      // Name/email revealed on demand and recorded, never listed. Only the
      // non-identity fields come off User (userId is already selected above and
      // keys the reveal).
      user: { select: { avatar: true } },
      payrollRecords: {
        orderBy: { periodEnd: 'desc' },
        take: 1,
        select: { id: true, periodStart: true, periodEnd: true, grossSalary: true, netSalary: true, status: true, paymentDate: true },
      },
    },
    // Was orderBy user.firstName; a sealed name is AES ciphertext and cannot be
    // sorted in the database. Ordered by hire date instead -- a stable, non-PHI
    // ordering. Name sorting, if wanted, happens after a reveal, client-side.
    orderBy: { hireDate: 'desc' },
  })

  return NextResponse.json({ staff })
}

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // Role from the database, not the session token: see src/lib/security/session-user.ts.
  const user = await userFromSession(session)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const body = await request.json()
  const { userId, employeeId, department, position, hireDate, salary, paymentSchedule, taxInfo, bankAccount } = body

  if (!userId || !employeeId || !department || !position || !salary) {
    return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
  }

  // A staff member must be reachable. Refuse onboarding until the person has a
  // contact address and phone on file (they add these in their own Settings).
  const gate = await requireContactDetails(userId, {
    message: 'This person needs a contact address and phone on file before they can be onboarded as staff.',
  })
  if (gate) return gate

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

  await logAudit({ userId: user.id, action: 'CREATE', entity: 'Staff', entityId: staff.id })

  return NextResponse.json({ staff }, { status: 201 })
}

import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

/**
 * Slice 15a Task 3: admin review of group leader applications. ADMIN/
 * SUPER_ADMIN only -- same inline guard as
 * src/app/api/admin/community-rooms/route.ts.
 */
async function requireAdmin() {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) return null
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, role: true } })
  if (!user || (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN')) return null
  return user
}

/** GET /api/admin/group-applications -- all applications, newest first, with applicant display info. */
export async function GET() {
  const admin = await requireAdmin()
  if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const applications = await prisma.groupApplication.findMany({
    orderBy: { createdAt: 'desc' },
    include: {
      applicant: { select: { id: true, firstName: true, lastName: true, email: true } },
    },
  })
  return NextResponse.json({ applications })
}

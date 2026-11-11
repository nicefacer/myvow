import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { userFromSession, isAdminRole } from '@/lib/security/session-user'
import { prisma } from '@/lib/prisma'
import { prismaElevated } from '@/lib/db-elevated'
import { adminPageActorFrom } from '@/lib/admin-pages/access'

export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // Beside the admin check, not in place of it: a staff member the Reports page
  // was granted to passes, a plain signed-in member still does not.
  // Role from the database, not the session token: see src/lib/security/session-user.ts.
  const user = await userFromSession(session)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const isAdmin = user.role === 'ADMIN' || user.role === 'SUPER_ADMIN'
  if (!isAdmin && !(await adminPageActorFrom(session, 'reports'))) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { searchParams } = new URL(request.url)
  const type = searchParams.get('type') ?? 'overview'

  // A grantee gets what the Reports page asks for and nothing the endpoint
  // happens to offer beside it. The page only ever requests the overview; the
  // cross-user subscriber listing is not part of what the grant was for.
  if (!isAdmin && type !== 'overview') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  const startDate = searchParams.get('startDate')
  const endDate = searchParams.get('endDate')

  const dateFilter: any = {}
  if (startDate) dateFilter.gte = new Date(startDate)
  if (endDate) dateFilter.lte = new Date(endDate)

  if (type === 'overview') {
    // The overview is the platform's revenue summary with two head counts beside
    // it. A grantee holds this page as programme reporting, and the spec keeps
    // revenue off the assignable list, so they get the counts and nothing
    // financial: no totals, no monthly series, no payment rows. The money is not
    // queried for them at all, rather than fetched and stripped, and a field
    // added to the admin response later stays administrator-only until someone
    // adds it here.
    if (!isAdmin) {
      const [users, volunteers] = await Promise.all([prisma.user.count(), prisma.volunteer.count()])
      return NextResponse.json({ overview: { users, volunteers } })
    }

    const [subscriptionRevenue, totalOrders, totalUsers, totalVolunteers, recentPayments, monthlyRevenue] =
      await Promise.all([
        prisma.covenantPayment.aggregate({
          where: { status: 'COMPLETED' },
          _sum: { amount: true },
          _count: true,
        }),
        prisma.order.aggregate({ _sum: { total: true }, _count: true }),
        prisma.user.count(),
        prisma.volunteer.count(),
        prisma.covenantPayment.findMany({
          where: { status: 'COMPLETED' },
          orderBy: { createdAt: 'desc' },
          take: 10,
          // Name/email revealed on demand and recorded, never listed.
          include: { user: { select: { id: true } } },
        }),
        prisma.$queryRaw`
        SELECT DATE_TRUNC('month', "createdAt") as month, SUM(amount) as total, COUNT(*) as count
        FROM "covenant_payments"
        WHERE "status" = 'COMPLETED' AND "createdAt" >= NOW() - INTERVAL '12 months'
        GROUP BY DATE_TRUNC('month', "createdAt")
        ORDER BY month ASC
      `,
      ])

    return NextResponse.json({
      overview: {
        subscriptions: {
          total: subscriptionRevenue._sum.amount ?? 0,
          count: subscriptionRevenue._count,
        },
        orders: { total: totalOrders._sum.total ?? 0, count: totalOrders._count },
        users: totalUsers,
        volunteers: totalVolunteers,
      },
      recentPayments,
      monthlyRevenue,
    })
  }

  if (type === 'subscribers') {
    // Cross-user, admin-wide listing (already gated to ADMIN/SUPER_ADMIN
    // above) -- deliberately on the elevated client (Slice 7 RLS).
    const subscribers = await prismaElevated.covenantSubscription.findMany({
      include: {
        // Name/email revealed on demand and recorded, never listed.
        user: { select: { id: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    })
    return NextResponse.json({ subscribers })
  }

  if (type === 'programs') {
    const programs = await prisma.program.findMany({
      include: {
        _count: { select: { beneficiaries: true, activities: true } },
      },
    })
    return NextResponse.json({ programs })
  }

  return NextResponse.json({ error: 'Invalid report type' }, { status: 400 })
}

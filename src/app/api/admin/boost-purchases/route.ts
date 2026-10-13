import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

/**
 * Boosts that have been bought: the admin's management view.
 *
 * This is the half that did not exist. A boost used to stamp `boostedUntil`
 * onto an entity and write a ledger row somewhere else, with nothing joining
 * them, so an admin could not answer what was boosted, by whom, or whether it
 * had expired.
 *
 * Buyers are shown by public display name, consistent with the bookings log.
 */

const ALLOWED_ROLES = ['ADMIN', 'SUPER_ADMIN']

async function requireAdmin() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  }
  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true, role: true },
  })
  if (!user || !ALLOWED_ROLES.includes(user.role)) {
    return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  }
  return { userId: user.id }
}

const PAGE_SIZE = 50

const Query = z.object({
  status: z.enum(['ACTIVE', 'EXPIRED', 'REFUNDED']).optional(),
  entityType: z.string().max(40).optional(),
  page: z.coerce.number().int().min(1).max(10_000).optional(),
})

export async function GET(request: NextRequest) {
  const auth = await requireAdmin()
  if ('error' in auth) return auth.error

  const raw = Object.fromEntries(
    [...new URL(request.url).searchParams.entries()].filter(([, value]) => value !== '')
  )
  const parsed = Query.safeParse(raw)
  if (!parsed.success) return NextResponse.json({ error: 'Invalid filters' }, { status: 400 })

  const { status, entityType, page = 1 } = parsed.data
  const where = { ...(status ? { status } : {}), ...(entityType ? { entityType } : {}) }
  const now = new Date()

  const [rows, total, revenue, activeNow] = await Promise.all([
    prisma.boostPurchase.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true,
        entityType: true,
        entityId: true,
        entityTitle: true,
        pricePaid: true,
        currency: true,
        durationDays: true,
        paymentMethod: true,
        startsAt: true,
        endsAt: true,
        status: true,
        createdAt: true,
        user: { select: { displayName: true } },
      },
    }),
    prisma.boostPurchase.count({ where }),
    // Refunded boosts are excluded: a refunded sale is not revenue, and
    // counting it is how a dashboard overstates what came in.
    prisma.boostPurchase.aggregate({
      where: { status: { not: 'REFUNDED' } },
      _sum: { pricePaid: true },
    }),
    prisma.boostPurchase.count({ where: { status: 'ACTIVE', endsAt: { gt: now } } }),
  ])

  return NextResponse.json({
    rows: rows.map((row) => ({
      ...row,
      // Decimal and Date cannot cross the JSON boundary intact.
      pricePaid: row.pricePaid.toString(),
      startsAt: row.startsAt.toISOString(),
      endsAt: row.endsAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
      buyerDisplayName: row.user.displayName?.trim() || 'Member',
      user: undefined,
    })),
    total,
    page,
    pageSize: PAGE_SIZE,
    totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    totals: {
      revenue: (revenue._sum.pricePaid ?? 0).toString(),
      activeNow,
    },
  })
}

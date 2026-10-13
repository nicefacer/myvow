import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { listBookingLog, bookingLogTotals } from '@/lib/analytics/bookings-log'
import { deriveRates, runAllBookingQueries } from '@/lib/analytics/bookings'

/**
 * The admin bookings log book.
 *
 * Rows carry display names only and never the client's note -- see
 * lib/analytics/bookings-log.ts. The aggregate panels come back with every
 * small cell already withheld.
 *
 * The role is re-read from the database rather than trusted off the session
 * token, matching the pattern in api/admin/analytics.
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

/**
 * `coerce.date()` on a blank string yields Invalid Date rather than
 * undefined, so empty query parameters are stripped before parsing instead of
 * reaching Postgres as a broken bound.
 */
const Query = z.object({
  status: z.enum(['PENDING', 'CONFIRMED', 'DECLINED', 'WITHDRAWN']).optional(),
  coach: z.string().max(120).optional(),
  service: z.string().max(200).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  page: z.coerce.number().int().optional(),
  limit: z.coerce.number().int().optional(),
  /** Omit the aggregate panels when only paging the rows. */
  panels: z.enum(['true', 'false']).optional(),
})

export async function GET(request: NextRequest) {
  const auth = await requireAdmin()
  if ('error' in auth) return auth.error

  const raw = Object.fromEntries(
    [...new URL(request.url).searchParams.entries()].filter(([, value]) => value !== '')
  )
  const parsed = Query.safeParse(raw)
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid filters' }, { status: 400 })
  }
  const filters = parsed.data

  try {
    const wantsPanels = filters.panels !== 'false'
    const [log, totals, panels] = await Promise.all([
      listBookingLog(filters),
      bookingLogTotals(),
      wantsPanels ? runAllBookingQueries() : Promise.resolve([]),
    ])

    return NextResponse.json({
      ...log,
      totals,
      panels,
      rates: wantsPanels ? deriveRates(panels) : null,
    })
  } catch (error) {
    console.error('[admin-bookings] query failed', error)
    return NextResponse.json({ error: 'Failed to load bookings' }, { status: 500 })
  }
}

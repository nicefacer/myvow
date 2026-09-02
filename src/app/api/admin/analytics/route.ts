import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { listQueries, describeQuery, runQuery } from '@/lib/analytics/queries'

/**
 * Internal analytics.
 *
 * Returns de-identified aggregates only: counts over months and enum values,
 * with any cohort below the floor withheld. There is no free-text query
 * parameter -- the caller names one of a fixed, reviewed set, because a
 * general query surface cannot be safely allowlisted.
 *
 * Every run is recorded. A de-identified aggregate is not a disclosure, so the
 * log is not an accounting-of-disclosures record; it is the evidence that the
 * boundary held, which is the first thing an auditor asks to see.
 */

const ALLOWED_ROLES = ['STAFF', 'ADMIN', 'SUPER_ADMIN']

async function requireAnalyst() {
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

/** Lists the available queries. No data, just the menu. */
export async function GET() {
  const auth = await requireAnalyst()
  if ('error' in auth) return auth.error

  return NextResponse.json({
    queries: listQueries().map((name) => ({ name, description: describeQuery(name) })),
  })
}

/** Runs one named query. */
export async function POST(req: Request) {
  const auth = await requireAnalyst()
  if ('error' in auth) return auth.error

  const body = (await req.json().catch(() => null)) as { query?: unknown } | null
  const name = typeof body?.query === 'string' ? body.query : ''
  if (!name) {
    return NextResponse.json({ error: 'Name a query. GET this route for the list.' }, { status: 400 })
  }

  let result
  try {
    result = await runQuery(name)
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Query failed.'
    // An unknown query name is the caller's mistake, not a server fault.
    const status = /unknown analytics query/i.test(message) ? 400 : 500
    if (status === 500) console.error('[analytics] query failed', name, err)
    return NextResponse.json({ error: message }, { status })
  }

  // Logged after the run, so a failed query does not record as having happened.
  await prisma.analyticsRun.create({
    data: {
      ranByUserId: auth.userId,
      queryName: name,
      bucketCount: result.suppression.total,
      suppressedCount: result.suppression.withheld,
    },
  })

  return NextResponse.json(result)
}

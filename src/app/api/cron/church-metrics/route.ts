import { NextResponse } from 'next/server'
import { rollupChurchDashboardMetrics } from '@/lib/church/analytics'
import { isCronAuthorized } from '@/lib/course-builder/http'

/**
 * Writes yesterday's ChurchDashboardMetric row for every active church.
 *
 * Yesterday, in UTC, because it is the most recent day that has finished: a
 * row for today would be overwritten by tomorrow's run with different numbers,
 * and anyone reading the history would see a day that never settled. Running
 * this twice is harmless -- the rollup upserts on church and date.
 *
 * The response carries counts only, never a church id, so a monitor can alert
 * on `failed` without the log becoming a list of congregations.
 */
export async function POST(req: Request) {
  // Constant-time, via the shared helper. A plain `!==` on a bearer secret
  // compares byte by byte and returns early, which leaks the secret's prefix
  // through response timing; the other cron routes already compare this way.
  if (!isCronAuthorized(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000)
  const result = await rollupChurchDashboardMetrics(yesterday)
  return NextResponse.json(result)
}

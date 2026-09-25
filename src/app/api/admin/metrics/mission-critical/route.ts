import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { calculateMissionCriticalMetrics } from '@/lib/analytics/mission-critical-metrics'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const role = (session.user as { role?: string }).role
  if (role !== 'ADMIN' && role !== 'SUPER_ADMIN' && role !== 'STAFF') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { searchParams } = new URL(request.url)
  const period = searchParams.get('period') ?? '30d'
  const customStart = searchParams.get('startDate')
  const customEnd = searchParams.get('endDate')

  let startDate: Date
  const endDate = customEnd ? new Date(customEnd) : new Date()

  if (customStart) {
    startDate = new Date(customStart)
  } else if (period === '7d') {
    startDate = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)
  } else if (period === '90d') {
    startDate = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000)
  } else if (period === '12m') {
    startDate = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000)
  } else {
    // Default 30 days
    startDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
  }

  try {
    const metrics = await calculateMissionCriticalMetrics({
      startDate,
      endDate,
    })

    return NextResponse.json(metrics)
  } catch (error) {
    console.error('[mission-critical-metrics] failed to calculate metrics', error)
    return NextResponse.json(
      { error: 'Failed to calculate mission-critical metrics' },
      { status: 500 }
    )
  }
}

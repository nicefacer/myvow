import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { calculateFinanceMetrics } from '@/lib/analytics/finance-metrics'
import { loadCashSnapshots, loadFinanceInputs } from '@/lib/analytics/finance-inputs'

export const dynamic = 'force-dynamic'

const MS_PER_DAY = 24 * 60 * 60 * 1000

const PERIOD_DAYS: Record<string, number> = {
  '30d': 30,
  '90d': 90,
  '12m': 365,
}

/**
 * Serves the FinanceReport page's period switcher.
 *
 * ADMIN and SUPER_ADMIN only -- no STAFF, unlike the mission-critical metrics
 * route next door. Burn rate and cash on hand are the figures a departing
 * employee can do the most with, and nothing on this surface is needed to do
 * staff work.
 */
export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const role = (session.user as { role?: string }).role
  if (role !== 'ADMIN' && role !== 'SUPER_ADMIN') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const period = new URL(request.url).searchParams.get('period') ?? '30d'
  const days = PERIOD_DAYS[period] ?? PERIOD_DAYS['30d']

  const endDate = new Date()
  const startDate = new Date(endDate.getTime() - days * MS_PER_DAY)

  try {
    // The entered inputs and the bank readings are loaded here rather than
    // inside the engine, which must not import the loader -- see the note
    // above calculateFinanceMetrics.
    const [inputs, cashSnapshots] = await Promise.all([
      loadFinanceInputs(),
      loadCashSnapshots({ startDate, endDate }),
    ])

    const metrics = await calculateFinanceMetrics({
      startDate,
      endDate,
      assumptions: inputs.assumptions,
      inputsEntered: inputs.source !== null,
      cashSnapshots,
    })
    return NextResponse.json(metrics)
  } catch (error) {
    console.error('[finance-metrics] failed to calculate metrics', error)
    return NextResponse.json(
      { error: 'Failed to calculate finance metrics' },
      { status: 500 }
    )
  }
}

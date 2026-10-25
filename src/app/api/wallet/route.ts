/**
 * GET /api/wallet -- the caller's own money (owner decision 2026-10-14):
 * the fiat wallet balance, every transaction in and out (wallet entries AND
 * what they paid by card -- src/lib/wallet/activity.ts), transaction metrics,
 * withdrawals, and whether a payout account is ready. Read by the Earnings page on every dashboard. Only ever
 * the caller's own wallet; the payout account id itself is never returned.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { handle, requireActor } from '@/lib/coach-storefront/http'
import { walletBalance, walletHistory } from '@/lib/wallet/wallet'
import { activityMetrics, moneyActivity } from '@/lib/wallet/activity'
import { listPayouts, payoutDestination } from '@/lib/shop/payouts'
import { buildPayoutsView } from '@/lib/money/payouts-view'

export const dynamic = 'force-dynamic'

export async function GET() {
  return handle(async () => {
    const actor = await requireActor()
    const now = new Date()
    const [balance, history, destination, payouts, activity] = await Promise.all([
      walletBalance(actor.userId, now),
      walletHistory(actor.userId, 50),
      payoutDestination(actor.userId),
      listPayouts(actor.userId),
      moneyActivity(actor.userId, now),
    ])
    return NextResponse.json({
      balance,
      history,
      // Metrics over everything; the list itself is the most recent 300.
      metrics: activityMetrics(activity, now),
      activity: activity.slice(0, 300),
      // Shared with GET /api/shop/seller, and carries the withdrawal window.
      payouts: buildPayoutsView(destination, payouts, now),
    })
  })
}

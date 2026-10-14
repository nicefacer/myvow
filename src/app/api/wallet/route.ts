/**
 * GET /api/wallet -- the caller's own fiat wallet (owner decision
 * 2026-10-14): balance, recent entries and withdrawals, and whether a payout
 * account is ready. Read by the Earnings page on every dashboard. Only ever
 * the caller's own wallet; the payout account id itself is never returned.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { handle, requireActor } from '@/lib/coach-storefront/http'
import { walletBalance, walletHistory } from '@/lib/wallet/wallet'
import { listPayouts, minWithdrawalCents, payoutDestination } from '@/lib/shop/payouts'

export const dynamic = 'force-dynamic'

export async function GET() {
  return handle(async () => {
    const actor = await requireActor()
    const [balance, history, destination, payouts] = await Promise.all([
      walletBalance(actor.userId),
      walletHistory(actor.userId, 50),
      payoutDestination(actor.userId),
      listPayouts(actor.userId),
    ])
    return NextResponse.json({
      balance,
      history,
      payouts: { ready: destination.ready, via: destination.via, minWithdrawalCents: minWithdrawalCents(), history: payouts },
    })
  })
}

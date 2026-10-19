/**
 * What the Earnings page is told about withdrawing (money-safety core, D3).
 *
 * GET /api/wallet and GET /api/shop/seller both return a `payouts` object for
 * the same panel, and both build it here, so the two cannot drift. The window
 * state travels with the rest of it so the client can grey the control out
 * instead of letting a seller click into the server's 409. The server still
 * refuses an out-of-window request (requestWithdrawal); this is a courtesy,
 * not a control.
 *
 * `nextWindowOpensAt` is nextWindowOpensAt() from window.ts, which is the next
 * opening strictly AFTER `now`: while the window is open it names next week's.
 * It is therefore null whenever the window is open, so no client can show a
 * seller who can withdraw right now that she must wait a week.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { minWithdrawalCents, type PayoutDestination } from '@/lib/shop/payouts'
import { nextWindowOpensAt, windowOpen } from './window'

export interface PayoutsView<H> {
  ready: boolean
  via: PayoutDestination['via']
  minWithdrawalCents: number
  /** True while the weekly withdrawal window is open at the moment of the response. */
  windowOpen: boolean
  /** ISO 8601 instant the window next opens; null while it is open. */
  nextWindowOpensAt: string | null
  history: H[]
}

export function buildPayoutsView<H>(
  destination: PayoutDestination,
  history: H[],
  now: Date,
  env: NodeJS.ProcessEnv = process.env
): PayoutsView<H> {
  const open = windowOpen(now, env)
  return {
    // Never the account id itself: whether withdrawals are possible is enough.
    ready: destination.ready,
    via: destination.via,
    minWithdrawalCents: minWithdrawalCents(env),
    windowOpen: open,
    nextWindowOpensAt: open ? null : nextWindowOpensAt(now, env).toISOString(),
    history,
  }
}

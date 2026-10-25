/**
 * The legal moves of a ShopPayout, in one table.
 *
 * Pure and database-free, mirroring src/lib/coach-products/order-state.ts:
 * every route that moves a payout asks this table first, so no route can
 * invent an edge. The repository then makes the move with an updateMany whose
 * WHERE names the source status (sourcesFor), so a raced second move changes
 * nothing.
 *
 *   REQUESTED  -> VERIFIED, REJECTED   (SYSTEM verifies with Stripe; ADMIN rejects)
 *   VERIFIED   -> AUTHORISED, REJECTED (ADMIN only: a named human authorises)
 *   AUTHORISED -> PAID, FAILED         (SYSTEM, in the Friday run)
 *   AUTHORISED -> REJECTED             (ADMIN: the run cannot pay it, see below)
 *   PAID, FAILED, REJECTED -> terminal
 *
 * AUTHORISED -> REJECTED exists because the Friday run can refuse to pay an
 * authorised payout for ever: when a refund lands after the request, the
 * seller's balance no longer covers it and every run leaves it AUTHORISED and
 * counts it payoutsStale (friday-run.ts). Without this edge that money is
 * debited, unpayable and unreturnable until the seller earns the shortfall
 * back. It is the ADMIN's move alone -- the money going back to a seller is a
 * named person's decision, exactly as a rejection before authorisation is --
 * and rejectPayout writes the WITHDRAWAL_RETURN that gives it back.
 *
 * There is deliberately no edge for SELLER. A seller asks for a payout (the
 * row is created REQUESTED) but can never move it: verification is the
 * system's, authorisation is an administrator's, and the transfer is made by
 * the weekly run. REQUESTED -> AUTHORISED does not exist, so an authorisation
 * can never skip the Stripe check.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

export const PAYOUT_STATUSES = [
  'REQUESTED',
  'VERIFIED',
  'AUTHORISED',
  'PAID',
  'FAILED',
  'REJECTED',
] as const

export type PayoutStatus = (typeof PAYOUT_STATUSES)[number]

/** Who is making the move. The system covers the verification step and the Friday run. */
export type PayoutActor = 'SELLER' | 'ADMIN' | 'SYSTEM'

type Edge = { to: PayoutStatus; by: readonly PayoutActor[] }

const EDGES: Record<PayoutStatus, readonly Edge[]> = {
  REQUESTED: [
    { to: 'VERIFIED', by: ['SYSTEM'] },
    { to: 'REJECTED', by: ['ADMIN'] },
  ],
  VERIFIED: [
    { to: 'AUTHORISED', by: ['ADMIN'] },
    { to: 'REJECTED', by: ['ADMIN'] },
  ],
  AUTHORISED: [
    { to: 'PAID', by: ['SYSTEM'] },
    { to: 'FAILED', by: ['SYSTEM'] },
    { to: 'REJECTED', by: ['ADMIN'] },
  ],
  PAID: [],
  FAILED: [],
  REJECTED: [],
}

export function canTransition(from: PayoutStatus, to: PayoutStatus, by: PayoutActor): boolean {
  return EDGES[from].some((edge) => edge.to === to && edge.by.includes(by))
}

/** Every status that may legally move to `to` by `by` -- the WHERE of an updateMany. */
export function sourcesFor(to: PayoutStatus, by: PayoutActor): PayoutStatus[] {
  return PAYOUT_STATUSES.filter((from) => canTransition(from, to, by))
}

export function isTerminal(status: PayoutStatus): boolean {
  return EDGES[status].length === 0
}

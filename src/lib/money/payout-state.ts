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
 *   PAID, FAILED, REJECTED -> terminal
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

/**
 * The legal moves of a CoachProductOrder, in one table.
 *
 * Pure and database-free, mirroring src/lib/escrow/state.ts: every route that
 * moves an order asks this table first, so no route can invent an edge. The
 * repository (orders.ts) then makes the move with an updateMany whose WHERE
 * names the source status, so a raced second move changes nothing.
 *
 *   PENDING    -> PAID, CANCELLED
 *   PAID       -> DELIVERING, REFUNDED, CANCELLED
 *   DELIVERING -> DELIVERED, REFUNDED
 *   DELIVERED  -> ACCEPTED, DELIVERING, REFUNDED  (buyer can send it back once)
 *   ACCEPTED   -> REFUNDED                        (admin only)
 *   REFUNDED, CANCELLED -> terminal
 *
 * DELIVERED -> DELIVERING exists because a buyer rejecting delivery must not
 * be a dispute: the coach fixing the work is the normal case. "Once" is a
 * fact about the row (sentBackAt), not about the edge, so it is enforced in
 * the repository rather than here.
 *
 * DELIVERED -> REFUNDED is not in the spec's table but follows from it: an
 * admin may refund at DELIVERING and at ACCEPTED, and refusing it at the one
 * state in between would only force a pointless accept-then-refund.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

export const ORDER_STATUSES = [
  'PENDING',
  'PAID',
  'DELIVERING',
  'DELIVERED',
  'ACCEPTED',
  'REFUNDED',
  'CANCELLED',
] as const

export type OrderStatus = (typeof ORDER_STATUSES)[number]

/** Who is making the move. The system covers the webhook and the crons. */
export type OrderActor = 'BUYER' | 'COACH' | 'ADMIN' | 'SYSTEM'

type Edge = { to: OrderStatus; by: readonly OrderActor[] }

const EDGES: Record<OrderStatus, readonly Edge[]> = {
  PENDING: [
    { to: 'PAID', by: ['SYSTEM'] },
    { to: 'CANCELLED', by: ['SYSTEM'] },
  ],
  PAID: [
    { to: 'DELIVERING', by: ['COACH'] },
    { to: 'REFUNDED', by: ['ADMIN'] },
    { to: 'CANCELLED', by: ['ADMIN'] },
  ],
  DELIVERING: [
    { to: 'DELIVERED', by: ['COACH'] },
    { to: 'REFUNDED', by: ['ADMIN'] },
  ],
  DELIVERED: [
    // SYSTEM: the acceptance window lapsed.
    { to: 'ACCEPTED', by: ['BUYER', 'SYSTEM'] },
    { to: 'DELIVERING', by: ['BUYER'] },
    { to: 'REFUNDED', by: ['ADMIN'] },
  ],
  ACCEPTED: [{ to: 'REFUNDED', by: ['ADMIN'] }],
  REFUNDED: [],
  CANCELLED: [],
}

export function canTransition(from: OrderStatus, to: OrderStatus, by: OrderActor): boolean {
  return EDGES[from].some((edge) => edge.to === to && edge.by.includes(by))
}

/** Every status that may legally move to `to` by `by` -- the WHERE of an updateMany. */
export function sourcesFor(to: OrderStatus, by: OrderActor): OrderStatus[] {
  return ORDER_STATUSES.filter((from) => canTransition(from, to, by))
}

export function isTerminal(status: OrderStatus): boolean {
  return EDGES[status].length === 0
}

/** Days a DELIVERED order waits for the buyer before it is accepted for them. */
export function acceptanceDays(env: NodeJS.ProcessEnv = process.env): number {
  const v = Number.parseInt(env.COACH_PRODUCT_ACCEPTANCE_DAYS ?? '', 10)
  return Number.isInteger(v) && v >= 0 && v <= 90 ? v : 3
}

/** Days after ACCEPTED before the transfer, so a refund is still possible. */
export function payoutHoldDays(env: NodeJS.ProcessEnv = process.env): number {
  const v = Number.parseInt(env.COACH_PRODUCT_PAYOUT_HOLD_DAYS ?? '', 10)
  return Number.isInteger(v) && v >= 0 && v <= 90 ? v : 7
}

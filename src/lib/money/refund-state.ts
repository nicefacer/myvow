/**
 * The legal moves of a RefundRequest, in one table (plan task A1).
 *
 * Pure and database-free, mirroring src/lib/money/payout-state.ts: every route
 * and every cron asks this table first, so nothing can invent an edge. The
 * repository then makes the move with an updateMany whose WHERE names the
 * source status (sourcesFor), so a raced second move changes nothing.
 *
 *   AGREED    -> QUEUED      (SYSTEM: dated for the next Friday run)
 *   AGREED    -> CANCELLED   (ADMIN)
 *   QUEUED    -> SENT        (SYSTEM: the run refunded it through the gateway)
 *   QUEUED    -> FAILED      (SYSTEM: the gateway refused)
 *   QUEUED    -> CANCELLED   (ADMIN)
 *   FAILED    -> QUEUED      (SYSTEM: the next run tries again)
 *   FAILED    -> CANCELLED   (ADMIN)
 *   SENT, CANCELLED -> terminal
 *
 * FAILED is deliberately NOT terminal. A gateway refusal does not settle
 * anything: the buyer is still owed the money, so the next run picks the row up
 * again, the same shape as AUTHORISED -> REJECTED existing on a payout the
 * Friday run can never pay. A refund that can never be sent is an
 * administrator's decision to cancel, with the reason recorded, and never a
 * state the system drops money into.
 *
 * There are deliberately no edges for BUYER or SELLER. They agree the FIGURE
 * (the dispute pipeline), and the row is created AGREED from that agreement;
 * after that neither can touch it. A buyer who could re-queue their own refund
 * could ask for it twice, and a seller who could cancel one could undo an
 * agreement they had already made.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

export const REFUND_STATUSES = ['AGREED', 'QUEUED', 'SENT', 'FAILED', 'CANCELLED'] as const

export type RefundStatus = (typeof REFUND_STATUSES)[number]

/** Who is making the move. SYSTEM is the Friday run and the queueing step. */
export type RefundActor = 'BUYER' | 'SELLER' | 'ADMIN' | 'SYSTEM'

type Edge = { to: RefundStatus; by: readonly RefundActor[] }

const EDGES: Record<RefundStatus, readonly Edge[]> = {
  AGREED: [
    { to: 'QUEUED', by: ['SYSTEM'] },
    { to: 'CANCELLED', by: ['ADMIN'] },
  ],
  QUEUED: [
    { to: 'SENT', by: ['SYSTEM'] },
    { to: 'FAILED', by: ['SYSTEM'] },
    { to: 'CANCELLED', by: ['ADMIN'] },
  ],
  FAILED: [
    { to: 'QUEUED', by: ['SYSTEM'] },
    { to: 'CANCELLED', by: ['ADMIN'] },
  ],
  SENT: [],
  CANCELLED: [],
}

export function canTransition(from: RefundStatus, to: RefundStatus, by: RefundActor): boolean {
  return EDGES[from].some((edge) => edge.to === to && edge.by.includes(by))
}

/** Every status that may legally move to `to` by `by` -- the WHERE of an updateMany. */
export function sourcesFor(to: RefundStatus, by: RefundActor): RefundStatus[] {
  return REFUND_STATUSES.filter((from) => canTransition(from, to, by))
}

export function isTerminal(status: RefundStatus): boolean {
  return EDGES[status].length === 0
}

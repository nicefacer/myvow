/**
 * The escrow state machine.
 *
 * One table is the only place a transition is permitted, so no route can
 * invent an edge. Pure and database-free, so every rule -- including every
 * illegal transition -- is exercised directly by tests.
 */

export type EscrowStatusName =
  | 'PENDING_PAYMENT'
  | 'HELD'
  | 'DISPUTED'
  | 'RELEASED'
  | 'PARTIALLY_REFUNDED'
  | 'REFUNDED'
  | 'CHARGED_BACK'

export type EscrowAction =
  | 'CHECKOUT_CREATED'
  | 'PAYMENT_CONFIRMED'
  | 'COUNSELOR_MARK_COMPLETE'
  | 'CLIENT_MARK_COMPLETE'
  | 'BOTH_PARTIES_COMPLETE'
  | 'AUTO_RELEASE'
  | 'CLIENT_DISPUTE'
  | 'DISPUTE_RESOLVED_NO_REFUND'
  | 'DISPUTE_RESOLVED_PARTIAL'
  | 'DISPUTE_RESOLVED_FULL'
  | 'ADMIN_REFUND'
  | 'CHARGEBACK_RECEIVED'

/**
 * Legal edges, and nothing else.
 *
 * RELEASED has no path back to REFUNDED: once money has left for the
 * counselor, a reversal is a chargeback or an admin clawback, not a refund.
 * CHARGED_BACK is reachable from a released escrow because chargeback rights
 * cannot be contracted away -- card networks allow roughly 120 days whatever
 * the platform's terms say, and a chargeback the ledger cannot represent
 * becomes an untracked loss.
 */
const LEGAL_TRANSITIONS: Readonly<Record<EscrowStatusName, readonly EscrowStatusName[]>> = {
  PENDING_PAYMENT: ['HELD'],
  HELD: ['RELEASED', 'DISPUTED', 'REFUNDED'],
  DISPUTED: ['RELEASED', 'PARTIALLY_REFUNDED', 'REFUNDED'],
  RELEASED: ['CHARGED_BACK'],
  PARTIALLY_REFUNDED: ['CHARGED_BACK'],
  REFUNDED: [],
  CHARGED_BACK: [],
}

export function canTransition(from: EscrowStatusName, to: EscrowStatusName): boolean {
  return LEGAL_TRANSITIONS[from]?.includes(to) ?? false
}

export function assertTransition(from: EscrowStatusName, to: EscrowStatusName): void {
  if (!canTransition(from, to)) {
    throw new Error(`Illegal escrow transition: ${from} -> ${to}`)
  }
}

export interface ReleaseCandidate {
  status: EscrowStatusName
  counselorCompletedAt: Date | null
  clientCompletedAt: Date | null
  autoReleaseAt: Date | null
}

/**
 * Whether an escrow is ready to release.
 *
 * Two paths: both parties confirmed, or the counselor confirmed and the
 * client's window elapsed. The client alone cannot release -- the counselor
 * has to claim delivery first. The window exists because clients in marital
 * crisis go quiet, and a counselor's money must not be stranded by a click
 * that never comes.
 */
export function shouldAutoRelease(escrow: ReleaseCandidate, now: Date): boolean {
  if (escrow.status !== 'HELD') return false
  if (!escrow.counselorCompletedAt) return false
  if (escrow.clientCompletedAt) return true
  return escrow.autoReleaseAt !== null && escrow.autoReleaseAt <= now
}

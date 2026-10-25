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
  /** The card network returned the money: the freeze is lifted. */
  | 'CHARGEBACK_REVERSED'
  /** The dispute closed against MyVow: the loss is final. */
  | 'CHARGEBACK_LOST'
  /**
   * A claim ended with no money owed -- withdrawn, or settled at nothing -- so
   * the session rejoins the ordinary release path with a fresh client window.
   * It moves no money by itself: DISPUTED -> HELD.
   */
  | 'CLAIM_CLOSED_NO_REFUND'

/**
 * Legal edges, and nothing else.
 *
 * RELEASED has no path back to REFUNDED: once money has left for the
 * counselor, a reversal is a chargeback or an admin clawback, not a refund.
 * CHARGED_BACK is reachable from a released escrow because chargeback rights
 * cannot be contracted away -- card networks allow roughly 120 days whatever
 * the platform's terms say, and a chargeback the ledger cannot represent
 * becomes an untracked loss.
 *
 * DISPUTED has two exits that move no money, and they exist for one caller
 * each: the outcome of a card dispute that took the money before the escrow
 * was released. That chargeback freezes the escrow at DISPUTED with
 * autoReleaseAt cleared (recordChargeback), and the three money-moving exits
 * are all wrong for it -- the buyer already has their money from the network,
 * so releasing pays the counselor twice over and refunding refunds twice.
 *
 *   DISPUTED -> HELD          the network returned the money, so the escrow
 *                             rejoins the ordinary release path. Taken only by
 *                             unfreezeEscrowForWonChargeback, and only when no
 *                             claim of the client's own is open: a live claim
 *                             keeps the escrow DISPUTED and is not clobbered.
 *   DISPUTED -> CHARGED_BACK  the dispute closed against MyVow, so the loss is
 *                             final and terminal is now the right answer.
 *                             Taken only by settleEscrowForLostChargeback.
 *
 * The freeze deliberately does NOT go straight to CHARGED_BACK: it is terminal,
 * so a dispute MyVow later WINS would leave a delivered session permanently
 * unpayable.
 */
const LEGAL_TRANSITIONS: Readonly<Record<EscrowStatusName, readonly EscrowStatusName[]>> = {
  PENDING_PAYMENT: ['HELD'],
  HELD: ['RELEASED', 'DISPUTED', 'REFUNDED'],
  DISPUTED: ['RELEASED', 'PARTIALLY_REFUNDED', 'REFUNDED', 'HELD', 'CHARGED_BACK'],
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

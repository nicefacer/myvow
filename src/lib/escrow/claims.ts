import type { EscrowStatusName } from '@/lib/escrow/state'

/**
 * Dispute claim rules. Pure, so every bound is directly testable.
 *
 * Three types rather than one slider, because the cases are genuinely
 * different: a counselor who accepted work outside what they could deliver
 * owes the whole fee back, whereas delivery that fell short of an agreed scope
 * is a partial matter for the client to quantify.
 */
export type ClaimTypeName = 'SCOPE_FAILURE' | 'QUALITY_SHORTFALL' | 'MISREPRESENTATION'

export type ClaimStatusName = 'AWAITING_COUNSELOR' | 'AWAITING_REVIEW' | 'RESOLVED' | 'WITHDRAWN'

/**
 * A claim still waiting on somebody, and so still a reason to hold the money.
 *
 * The two DisputeStatus values that are not an ending: the counselor has yet
 * to reply, or a reviewer has yet to decide. RESOLVED carries the decision and
 * WITHDRAWN means the client dropped it, and neither holds anything any more.
 * This is the set /admin/disputes queues, and it is what decides whether a
 * chargeback MyVow wins may return an escrow to HELD -- a live claim keeps it
 * DISPUTED, because unfreezing would release money the claim is contesting.
 */
export const OPEN_CLAIM_STATUSES = ['AWAITING_COUNSELOR', 'AWAITING_REVIEW'] as const

export function isOpenClaim(claim: { status: string } | null | undefined): boolean {
  if (!claim) return false
  return (OPEN_CLAIM_STATUSES as readonly string[]).includes(claim.status)
}

/** How long a counselor has to reply before triage proceeds without them. */
export const COUNSELOR_REPLY_HOURS = 48

const MAX_BPS = 10_000
/** Quality shortfalls are capped at 70%: some value was delivered. */
const QUALITY_SHORTFALL_MAX_BPS = 7_000

export function assertClaimBounds(claimType: ClaimTypeName, requestedRefundBps: number): void {
  if (
    !Number.isInteger(requestedRefundBps) ||
    requestedRefundBps < 0 ||
    requestedRefundBps > MAX_BPS
  ) {
    throw new Error(`requestedRefundBps must be an integer between 0 and ${MAX_BPS}`)
  }

  if (claimType === 'QUALITY_SHORTFALL') {
    if (requestedRefundBps < 1 || requestedRefundBps > QUALITY_SHORTFALL_MAX_BPS) {
      throw new Error(
        `A quality shortfall claim must be between 1 and ${QUALITY_SHORTFALL_MAX_BPS} bps`
      )
    }
    return
  }

  if (claimType === 'MISREPRESENTATION' && requestedRefundBps !== MAX_BPS) {
    // The platform garbled the brief, so the client did not get what they
    // asked for at all. There is no partial version of that.
    throw new Error('A misrepresentation claim is always a full refund')
  }
}

/**
 * Whether a claim may be filed.
 *
 * Only while the escrow is HELD, only after the counselor has claimed delivery
 * (which is what sets autoReleaseAt), and only inside the client's window.
 * Once released the payment is final on the platform -- the remaining remedy
 * is a chargeback, which is outside platform control.
 */
export function canFileClaim(
  escrow: { status: EscrowStatusName; autoReleaseAt: Date | null },
  now: Date
): boolean {
  if (escrow.status !== 'HELD') return false
  if (!escrow.autoReleaseAt) return false
  return escrow.autoReleaseAt > now
}

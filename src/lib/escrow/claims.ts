import type { EscrowStatusName } from '@/lib/escrow/state'
import { OPEN_CLAIM_STATUSES, type ClaimStatus } from '@/lib/disputes/claim-state'
import {
  RefundOutsideBandError,
  isInRefundBand,
  refundBandCeilingBps,
  refundBandFloorBps,
} from '@/lib/money/refund-band'

/**
 * Dispute claim rules. Pure, so every bound is directly testable.
 *
 * Three types rather than one slider, because the cases are genuinely
 * different: a counselor who accepted work outside what they could deliver
 * owes the whole fee back, whereas delivery that fell short of an agreed scope
 * is a partial matter for the client to quantify.
 */
export type ClaimTypeName = 'SCOPE_FAILURE' | 'QUALITY_SHORTFALL' | 'MISREPRESENTATION'

export type ClaimStatusName = ClaimStatus

/**
 * A claim still waiting on somebody, and so still a reason to hold the money.
 *
 * Re-exported from the claim state table (src/lib/disputes/claim-state.ts)
 * rather than listed again here. It was a literal pair until the
 * party-to-party stage landed, and the day AWAITING_CLIENT was added a second
 * list would have gone stale silently: a claim waiting on the BUYER would have
 * stopped counting as open, the escrow freeze would have lifted underneath
 * them, and the money could have released while they were still deciding.
 *
 * This is the set /admin/disputes queues, and it is what decides whether a
 * chargeback MyVow wins may return an escrow to HELD -- a live claim keeps it
 * DISPUTED, because unfreezing would release money the claim is contesting.
 */
export { OPEN_CLAIM_STATUSES } from '@/lib/disputes/claim-state'

export function isOpenClaim(claim: { status: string } | null | undefined): boolean {
  if (!claim) return false
  return (OPEN_CLAIM_STATUSES as readonly string[]).includes(claim.status)
}

/** How long a counselor has to reply before triage proceeds without them. */
export const COUNSELOR_REPLY_HOURS = 48

const MAX_BPS = 10_000

export function assertClaimBounds(
  claimType: ClaimTypeName,
  requestedRefundBps: number,
  env: NodeJS.ProcessEnv = process.env
): void {
  if (
    !Number.isInteger(requestedRefundBps) ||
    requestedRefundBps < 0 ||
    requestedRefundBps > MAX_BPS
  ) {
    throw new Error(`requestedRefundBps must be an integer between 0 and ${MAX_BPS}`)
  }

  if (claimType === 'QUALITY_SHORTFALL') {
    // The band, and nothing else (amendment M1). A quality shortfall is the
    // attended job: the counselor turned up and did the work, and the question
    // is only how much of the fee survives the shortfall. Both extremes are
    // other claims -- work not attended at all, or whose instructions were
    // ignored, is a SCOPE_FAILURE at 100%, and work delivered as agreed is a
    // claim that gets denied -- so neither is reachable from here. The old
    // bound (1 to 7000 bps) allowed a token 1% ask and capped a buyer below
    // the 80% the policy now lets them recover.
    if (!isInRefundBand(requestedRefundBps, env)) {
      throw new RefundOutsideBandError(
        requestedRefundBps,
        refundBandFloorBps(env),
        refundBandCeilingBps(env)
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

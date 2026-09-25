/**
 * Escrow money arithmetic.
 *
 * Pure: no database, no environment, no network. Every money bug that matters
 * on this platform is in this file, so it is exhaustively testable in
 * isolation.
 *
 * All amounts are integer minor units -- cents, kobo, or the local equivalent.
 * Never Decimal, never floats. `Counselor.hourlyRateCents` set this convention;
 * decimal money plus foreign exchange invites rounding drift, and a financial
 * ledger is the wrong place to discover it.
 */

/** Platform's default cut, in basis points. 1700 = 17%. */
export const DEFAULT_PLATFORM_FEE_BPS = 1700

const BPS_DENOMINATOR = 10_000

function assertMinorUnits(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative integer of minor units, got ${value}`)
  }
}

function assertBps(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0 || value > BPS_DENOMINATOR) {
    throw new Error(`${label} must be an integer between 0 and ${BPS_DENOMINATOR}, got ${value}`)
  }
}

/**
 * Splits a booking between the platform's take and the counselor's share.
 *
 * The counselor's share here is BEFORE the payment processor's fee, which is
 * also theirs to bear but is not known until the charge settles; see
 * `settleProcessorFee`. So `counselorPayoutCents` is not what is transferred.
 *
 * The platform's share is floored and the counselor takes the remainder, so
 * the two always sum back to the input exactly. Cents can neither vanish nor
 * be invented, whatever the rate.
 */
export function splitFee(
  netCents: number,
  feeBps: number
): { platformTakeCents: number; counselorPayoutCents: number } {
  assertMinorUnits(netCents, 'netCents')
  assertBps(feeBps, 'feeBps')

  const platformTakeCents = Math.floor((netCents * feeBps) / BPS_DENOMINATOR)
  return { platformTakeCents, counselorPayoutCents: netCents - platformTakeCents }
}

/**
 * Splits an upheld refund proportionally.
 *
 * The platform refunds its fee share and the counselor refunds theirs, so the
 * platform never keeps a full fee on a service it has just adjudicated as
 * deficient.
 *
 * The client's total is authoritative and computed from gross; the counselor
 * absorbs the rounding, so the two givebacks always sum to exactly what the
 * client receives.
 */
export function splitRefund(input: {
  grossCents: number
  platformTakeCents: number
  counselorPayoutCents: number
  refundBps: number
}): { clientRefundCents: number; platformGivebackCents: number; counselorGivebackCents: number } {
  const { grossCents, platformTakeCents, counselorPayoutCents, refundBps } = input
  assertMinorUnits(grossCents, 'grossCents')
  assertMinorUnits(platformTakeCents, 'platformTakeCents')
  assertMinorUnits(counselorPayoutCents, 'counselorPayoutCents')
  assertBps(refundBps, 'refundBps')

  if (platformTakeCents + counselorPayoutCents !== grossCents) {
    throw new Error('platformTakeCents + counselorPayoutCents must equal grossCents')
  }

  const clientRefundCents = Math.floor((grossCents * refundBps) / BPS_DENOMINATOR)
  const platformGivebackCents = Math.floor((platformTakeCents * refundBps) / BPS_DENOMINATOR)
  const counselorGivebackCents = clientRefundCents - platformGivebackCents

  return { clientRefundCents, platformGivebackCents, counselorGivebackCents }
}

/**
 * Settles what the counselor is actually paid, net of the payment
 * processor's fee.
 *
 * The marketplace fee is 17% platform take PLUS the processor's actual
 * transaction fee, both deducted from the counselor. `splitFee` covers the
 * take at booking; this covers the processor fee, which is only known once
 * the charge settles.
 *
 * `counselorRetainedCents` is the counselor's share before the processor fee,
 * less anything they gave back in a refund. `refundBps` is the share of the
 * charge returned to the client (0 for an ordinary release).
 *
 * Refunds: the processor does not return its fee when a charge is refunded,
 * so the fee is split in the same proportion as the money. The counselor
 * bears the fee on the part of the charge that is NOT refunded; the platform
 * bears the fee on the part that is. At refundBps 0 the counselor bears the
 * whole fee (the release formula); at 10000 they bear none of it (the client
 * got everything back and the counselor keeps nothing to deduct it from).
 * The platform's portion is floored, as in `splitRefund`, so any rounding
 * cent falls to the counselor's side exactly as it does there.
 *
 * Fee larger than the counselor's share: the payout never goes below zero.
 * The counselor bears the fee only up to what they retain, and the platform
 * bears the excess. It is reported as `platformProcessorFeeCents` (and the
 * caller logs it) rather than silently producing a negative transfer or a
 * debt nobody agreed to. This can only happen on very small charges, where a
 * fixed per-charge fee outweighs 83% of the amount.
 *
 * Every output is an integer, and
 *   counselorProcessorFeeCents + platformProcessorFeeCents === processorFeeCents
 *   counselorPayoutCents + counselorProcessorFeeCents === counselorRetainedCents
 * always hold.
 */
export function settleProcessorFee(input: {
  counselorRetainedCents: number
  processorFeeCents: number
  refundBps: number
}): {
  counselorProcessorFeeCents: number
  platformProcessorFeeCents: number
  counselorPayoutCents: number
} {
  const { counselorRetainedCents, processorFeeCents, refundBps } = input
  assertMinorUnits(counselorRetainedCents, 'counselorRetainedCents')
  assertMinorUnits(processorFeeCents, 'processorFeeCents')
  assertBps(refundBps, 'refundBps')

  const platformPortion = Math.floor((processorFeeCents * refundBps) / BPS_DENOMINATOR)
  const counselorNominal = processorFeeCents - platformPortion
  const counselorProcessorFeeCents = Math.min(counselorNominal, counselorRetainedCents)

  return {
    counselorProcessorFeeCents,
    platformProcessorFeeCents: processorFeeCents - counselorProcessorFeeCents,
    counselorPayoutCents: counselorRetainedCents - counselorProcessorFeeCents,
  }
}

/**
 * Divides one processor fee across the escrows a single charge funded (the
 * sessions of a package), in proportion to each escrow's amount.
 *
 * Each share is floored and the last escrow takes what the floors left, the
 * same discipline `splitPackage` uses, so the shares always sum to exactly
 * the fee the processor charged.
 */
export function apportionFee(feeCents: number, amountsCents: readonly number[]): number[] {
  assertMinorUnits(feeCents, 'feeCents')
  if (amountsCents.length === 0) throw new Error('apportionFee needs at least one amount')
  amountsCents.forEach((a, i) => assertMinorUnits(a, `amountsCents[${i}]`))

  const total = amountsCents.reduce((sum, a) => sum + a, 0)
  if (total === 0) {
    // Nothing was charged, so no share is larger than another; the fee (if a
    // processor ever charged one on a zero charge) lands on the last escrow.
    return amountsCents.map((_, i) => (i === amountsCents.length - 1 ? feeCents : 0))
  }

  const shares = amountsCents.map((a) => Math.floor((feeCents * a) / total))
  const assigned = shares.slice(0, -1).reduce((sum, s) => sum + s, 0)
  shares[shares.length - 1] = feeCents - assigned
  return shares
}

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
 * Splits a booking between the platform and the counselor.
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

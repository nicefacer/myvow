/**
 * What an affiliate earns, and — more importantly — what they cannot earn on.
 *
 * MyVow pays 5% for referrals. The whole design turns on which referrals
 * qualify, because paying for a *counseling client* referral is:
 *
 *   - a third-degree felony in Florida (Patient Brokering Act, §817.505),
 *   - prohibited fee-splitting in California (B&P §650) and New York
 *     (Education Law §6509-a),
 *   - a breach of ACA C.6.d and APA ethics that can cost the counselor their
 *     licence.
 *
 * None of those depend on Medicare being involved; they reach cash-pay
 * arrangements. So commission is earned on two lanes only, neither of which is
 * a patient referral: a chat assistant subscription, which is a software sale,
 * and counselor recruitment, which brings a provider to the platform rather
 * than a patient to a provider.
 *
 * The other half of keeping this defensible lives in the ledger: the
 * commission comes out of the PLATFORM's share, never the counselor's. If a
 * counselor's payout ever moved because a client arrived by referral, MyVow
 * would be splitting a licensee's professional fee with a non-licensee, which
 * is the exact thing the statutes above prohibit.
 */

export const COMMISSION_BPS = 500

/** Bounded on purpose. A perpetual revenue share is much harder to defend. */
export const RECRUITMENT_WINDOW_MONTHS = 12

export type CommissionableLane =
  | 'CHAT_SUBSCRIPTION'
  | 'COUNSELOR_RECRUITMENT'
  | 'CLINICAL_SESSION'
  | 'PASTORAL_SESSION'

/**
 * The allowlist. Anything not named here earns nothing.
 *
 * Written as an explicit set rather than a check against the forbidden lanes,
 * so a lane added later earns nothing until somebody deliberately adds it.
 * Defaulting to "pay" would be the wrong direction to be wrong in.
 */
const EARNING_LANES: ReadonlySet<string> = new Set<CommissionableLane>([
  'CHAT_SUBSCRIPTION',
  'COUNSELOR_RECRUITMENT',
])

export function earnsCommission(lane: CommissionableLane): boolean {
  return EARNING_LANES.has(lane)
}

function assertMinorUnits(cents: number, label: string): void {
  if (!Number.isInteger(cents)) throw new Error(`${label} must be an integer, got ${cents}`)
  if (cents < 0) throw new Error(`${label} must not be negative, got ${cents}`)
}

/**
 * 5% of a base, rounded DOWN.
 *
 * Down, because the remainder has to go somewhere and the platform is the only
 * party that can absorb it without anyone being short-changed. Rounding up
 * would pay an affiliate a fraction of a cent the platform never collected.
 */
export function commissionFor(baseCents: number): number {
  assertMinorUnits(baseCents, 'baseCents')
  return Math.floor((baseCents * COMMISSION_BPS) / 10_000)
}

/**
 * How much of a commission a refund takes back.
 *
 * Rounds UP, the mirror of the round-down on accrual: on the way out the
 * platform keeps the fraction, on the way back it recovers the whole cent.
 * Both directions favour the platform by less than a penny, which is the only
 * defensible place for the rounding error to sit.
 */
export function reverseCommission(input: {
  commissionCents: number
  baseCents: number
  refundedCents: number
}): number {
  assertMinorUnits(input.commissionCents, 'commissionCents')
  assertMinorUnits(input.baseCents, 'baseCents')
  assertMinorUnits(input.refundedCents, 'refundedCents')

  if (input.baseCents === 0 || input.refundedCents === 0) return 0

  const refunded = Math.min(input.refundedCents, input.baseCents)
  const proportional = Math.ceil((input.commissionCents * refunded) / input.baseCents)
  return Math.min(proportional, input.commissionCents)
}

/**
 * Whether a counselor's activity still earns their recruiter a commission.
 *
 * Half-open: earning starts at approval and stops the moment the window
 * closes, so the boundary belongs to exactly one side.
 */
export function withinRecruitmentWindow(approvedAt: Date, at: Date): boolean {
  if (at < approvedAt) return false
  const expiry = new Date(approvedAt.getTime())
  expiry.setUTCMonth(expiry.getUTCMonth() + RECRUITMENT_WINDOW_MONTHS)
  return at < expiry
}

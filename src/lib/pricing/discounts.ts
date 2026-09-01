/**
 * Discount code validation.
 *
 * Pure: no database, no environment, no clock reads except the `now` passed
 * in. That makes the security boundary below directly testable, which matters
 * more here than anywhere else in this subsystem.
 *
 * One engine for every owner. Subsystem D reuses it for course and church
 * codes rather than growing a second implementation -- discount logic is not
 * something to maintain two versions of.
 */

export type DiscountRejectionReason =
  | 'COUPON_INACTIVE'
  | 'COUPON_EXPIRED'
  | 'MAX_REDEMPTIONS_REACHED'
  | 'CURRENCY_MISMATCH'
  | 'OWNER_MISMATCH'
  | 'PER_CLIENT_LIMIT_REACHED'

export interface DiscountCandidate {
  ownerType: 'COUNSELOR' | 'CHURCH' | 'PLATFORM'
  ownerCounselorId: string | null
  /** Set when ownerType is CHURCH. */
  ownerChurchId: string | null
  discountType: 'PERCENTAGE' | 'FIXED_AMOUNT'
  /** Basis points for PERCENTAGE, minor units for FIXED_AMOUNT. */
  discountValue: number
  /** Required for FIXED_AMOUNT; ignored for PERCENTAGE. */
  currency: string | null
  maxRedemptions: number
  currentRedemptions: number
  perClientLimit: number
  validFrom: Date
  validUntil: Date
  isActive: boolean
}

export interface DiscountContext {
  counselorId: string
  /** Churches the buyer has an ACTIVE membership in. */
  subjectChurchIds: string[]
  currency: string
  grossCents: number
  /** How many times this subject has already redeemed this code. */
  subjectRedemptions: number
  now: Date
}

export type DiscountVerdict =
  | { status: 'APPROVED'; discountCents: number }
  | { status: 'REJECTED'; reason: DiscountRejectionReason }

const BPS_DENOMINATOR = 10_000

function reject(reason: DiscountRejectionReason): DiscountVerdict {
  return { status: 'REJECTED', reason }
}

/**
 * Whether this code's owner sells the thing being bought.
 *
 * THIS IS A SECURITY BOUNDARY, not a filter. A code owned by counselor A
 * applying to counselor B's service would let one counselor spend another's
 * margin, and a church code applying outside its congregation would give away
 * a discount the church is funding. Named regression tests cover both.
 */
function ownsThisSale(candidate: DiscountCandidate, context: DiscountContext): boolean {
  if (candidate.ownerType === 'PLATFORM') return true
  if (candidate.ownerType === 'COUNSELOR') {
    return candidate.ownerCounselorId !== null && candidate.ownerCounselorId === context.counselorId
  }
  // CHURCH: the buyer must actually belong to the owning church. Invited and
  // removed memberships are excluded upstream, so only accepted affiliations
  // reach here.
  return (
    candidate.ownerChurchId !== null && context.subjectChurchIds.includes(candidate.ownerChurchId)
  )
}

export function validateDiscountCode(
  candidate: DiscountCandidate,
  context: DiscountContext
): DiscountVerdict {
  // Ownership first: a caller must not be able to learn anything about a code
  // that is not theirs by observing which other rejection it produces.
  if (!ownsThisSale(candidate, context)) return reject('OWNER_MISMATCH')

  if (!candidate.isActive) return reject('COUPON_INACTIVE')

  if (context.now < candidate.validFrom || context.now > candidate.validUntil) {
    return reject('COUPON_EXPIRED')
  }

  if (candidate.currentRedemptions >= candidate.maxRedemptions) {
    return reject('MAX_REDEMPTIONS_REACHED')
  }

  if (context.subjectRedemptions >= candidate.perClientLimit) {
    return reject('PER_CLIENT_LIMIT_REACHED')
  }

  if (
    candidate.discountType === 'FIXED_AMOUNT' &&
    candidate.currency !== null &&
    candidate.currency !== context.currency
  ) {
    return reject('CURRENCY_MISMATCH')
  }

  const raw =
    candidate.discountType === 'PERCENTAGE'
      ? Math.floor((context.grossCents * candidate.discountValue) / BPS_DENOMINATOR)
      : candidate.discountValue

  // Capped at the gross so a generous code produces a free booking rather than
  // a negative one, and floored at zero so a nonsense value cannot add money.
  const discountCents = Math.max(0, Math.min(raw, context.grossCents))

  return { status: 'APPROVED', discountCents }
}

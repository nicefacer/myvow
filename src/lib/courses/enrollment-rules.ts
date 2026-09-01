/**
 * Enrollment rules that need no database and no payment gateway.
 *
 * Deliberately separate from enrollment.ts, which constructs the Stripe client
 * at import time -- that cannot load under jsdom, and these rules decide who
 * gets a seat, so they must be testable.
 */

export function priceForTier(
  course: { singlePriceCents: number; couplePriceCents: number | null },
  tier: 'SINGLE' | 'COUPLE'
): number {
  if (tier === 'COUPLE') {
    if (course.couplePriceCents === null) {
      // A PROVIDER course has no couple tier. Falling back to the single price
      // would silently sell a seat nobody asked for.
      throw new Error('This course is not sold on a couple tier.')
    }
    return course.couplePriceCents
  }
  return course.singlePriceCents
}

/**
 * Whether a partner may be invited.
 *
 * A single-tier enrollment bought one seat; inviting on it would give away a
 * second. An accepted partner cannot be replaced, because their answers and
 * progress are already attached to the enrollment.
 */
export function canInvitePartner(enrollment: {
  tier: 'SINGLE' | 'COUPLE'
  partnerSubjectId: string | null
  partnerAcceptedAt: Date | null
}): { ok: true } | { ok: false; reason: 'SINGLE_TIER' | 'ALREADY_ACCEPTED' } {
  if (enrollment.tier === 'SINGLE') return { ok: false, reason: 'SINGLE_TIER' }
  if (enrollment.partnerAcceptedAt || enrollment.partnerSubjectId) {
    return { ok: false, reason: 'ALREADY_ACCEPTED' }
  }
  return { ok: true }
}

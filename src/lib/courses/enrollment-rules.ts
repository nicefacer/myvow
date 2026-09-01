/**
 * Enrollment rules that need no database and no payment gateway.
 *
 * Deliberately separate from enrollment.ts, which constructs the Stripe client
 * at import time -- that cannot load under jsdom, and these rules decide who
 * gets a seat, so they must be testable.
 */

export function priceForTier(
  course: { singlePriceCents: number; couplePriceCents: number },
  tier: 'SINGLE' | 'COUPLE'
): number {
  return tier === 'COUPLE' ? course.couplePriceCents : course.singlePriceCents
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

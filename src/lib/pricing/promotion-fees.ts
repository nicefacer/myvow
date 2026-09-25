/**
 * Fee tiers for the "promote my event/program" directory listing flow
 * (Slice 2 commerce-content).
 *
 * ASSUMPTION FLAGGED FOR THE OWNER: the spec's Open Question O2 left the
 * actual fee amounts unconfirmed. These two tiers are a placeholder schedule
 * so the pay -> publish -> boost flow is real and testable now; the owner
 * should replace the amounts (or move them into BoostPricing-style admin
 * config) once real pricing is decided. Nothing else in the flow needs to
 * change when that happens -- callers only ever go through
 * `feeTierFor`/`PROMOTION_FEE_TIERS`.
 */
export const PROMOTION_FEE_TIERS = {
  STANDARD: { amount: 25, boostDays: 7, label: 'Standard listing (7 days featured)' },
  FEATURED: { amount: 75, boostDays: 30, label: 'Featured listing (30 days featured)' },
} as const

export type PromotionFeeTier = keyof typeof PROMOTION_FEE_TIERS

export function isPromotionFeeTier(value: unknown): value is PromotionFeeTier {
  return value === 'STANDARD' || value === 'FEATURED'
}

export function feeTierFor(tier: PromotionFeeTier) {
  return PROMOTION_FEE_TIERS[tier]
}

/**
 * What the church dashboard can truthfully say about a church's plan.
 *
 * As of this writing MyVow holds NO billing record for a church: no Stripe
 * customer or subscription id on Church, no church invoice or payment table,
 * and the Stripe checkout and webhook handle member AI subscriptions, shop
 * orders and counselor marketplace payments only. So the only billing facts
 * that exist are the two columns on Church. This module returns those and
 * says, in a field the page must honour, that billing is not connected.
 *
 * It deliberately returns no price. src/lib/pricing.ts publishes the church
 * plans as ENTERPRISE_TIERS (Team, Ministry, Enterprise), priced per seat,
 * while Church.subscriptionTier defaults to 'Standard', which is none of
 * them. Mapping one to the other would be inventing what a church pays.
 * publishedPlanFor() exposes whether a recorded tier matches a published plan
 * at all, so the mismatch is testable rather than papered over.
 */
import { ENTERPRISE_TIERS, type EnterpriseTier } from '@/lib/pricing'

export interface ChurchBillingView {
  /** Always false until a billing record exists for churches. */
  billingConnected: false
  /** Church.subscriptionTier, as stored. */
  planOnRecord: string
  /** Church.maxMemberLicenses, as stored. Not currently enforced anywhere. */
  memberLicences: number
}

export function churchBillingView(church: {
  subscriptionTier: string
  maxMemberLicenses: number
}): ChurchBillingView {
  return {
    billingConnected: false,
    planOnRecord: church.subscriptionTier,
    memberLicences: church.maxMemberLicenses,
  }
}

/** The published plan a recorded tier names, or null if it names none. */
export function publishedPlanFor(tier: string): EnterpriseTier | null {
  const wanted = tier.trim().toUpperCase()
  return (
    ENTERPRISE_TIERS.find((t) => t.id === wanted || t.name.toUpperCase() === wanted) ?? null
  )
}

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
 * plans as CHURCH_TIERS (Community, Impact, Enterprise), priced per month, and
 * Church.subscriptionTier now defaults to COMMUNITY, the entry-level one -- so
 * a stored tier names a real published plan. It used to default to 'Standard',
 * which named none of them; publishedPlanFor() still returns null for that
 * legacy value, so an old row is visibly unmatched rather than silently priced.
 */
import { CHURCH_TIERS, type ChurchTier } from '@/lib/pricing'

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

/** The published church plan a recorded tier names, or null if it names none. */
export function publishedPlanFor(tier: string): ChurchTier | null {
  const wanted = tier.trim().toUpperCase()
  return (
    CHURCH_TIERS.find((t) => t.id === wanted || t.name.toUpperCase() === wanted) ?? null
  )
}

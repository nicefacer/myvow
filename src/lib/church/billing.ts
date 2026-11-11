/**
 * What the church dashboard can truthfully say about a church's plan.
 *
 * Church billing is connected: an administrator subscribes from the dashboard
 * through Stripe Checkout (src/app/api/church/[churchId]/billing/checkout),
 * and the signed webhook records the outcome on Church (billingStatus,
 * stripeCustomerId, stripeSubscriptionId -- see src/lib/church/subscription.ts).
 * This module turns those columns into what the page shows. It returns no
 * invoice, card or billing date, because MyVow stores none; Stripe's billing
 * portal shows those to the church directly.
 *
 * A stored tier names a published plan in CHURCH_TIERS (src/lib/pricing.ts).
 * publishedPlanFor() still returns null for the legacy 'Standard' value, so an
 * old row is visibly unmatched rather than silently priced.
 */
import { CHURCH_TIERS, type ChurchTier } from '@/lib/pricing'
import { asChurchBillingStatus, type ChurchBillingStatus } from '@/lib/church/billing-plans'

export interface ChurchBillingView {
  /** True while a paid subscription is live (ACTIVE, or PAST_DUE in grace). */
  billingConnected: boolean
  /** Church.billingStatus, narrowed to the four known states. */
  status: ChurchBillingStatus
  /** Church.subscriptionTier, as stored. */
  planOnRecord: string
  /** Church.maxMemberLicenses, as stored. Enforced by src/lib/church/seats.ts. */
  memberLicences: number
  /** Whether Stripe holds a customer for this church (Manage billing works). */
  hasBillingAccount: boolean
}

export function churchBillingView(church: {
  subscriptionTier: string
  maxMemberLicenses: number
  billingStatus?: string | null
  stripeCustomerId?: string | null
}): ChurchBillingView {
  const status = asChurchBillingStatus(church.billingStatus ?? 'NONE')
  return {
    billingConnected: status === 'ACTIVE' || status === 'PAST_DUE',
    status,
    planOnRecord: church.subscriptionTier,
    memberLicences: church.maxMemberLicenses,
    hasBillingAccount: Boolean(church.stripeCustomerId),
  }
}

/** The published church plan a recorded tier names, or null if it names none. */
export function publishedPlanFor(tier: string): ChurchTier | null {
  const wanted = tier.trim().toUpperCase()
  return (
    CHURCH_TIERS.find((t) => t.id === wanted || t.name.toUpperCase() === wanted) ?? null
  )
}

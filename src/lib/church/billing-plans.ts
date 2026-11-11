/**
 * The pure rules of church billing: which plans are sold online, the billing
 * states, and the seats each plan grants. No database access, so the client
 * dashboard panel can import it; the webhook writes live in
 * src/lib/church/subscription.ts.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { ChurchTier } from '@/lib/pricing'

/** The church plans a church can buy online. Enterprise is agreed directly. */
export type SellableChurchTier = 'COMMUNITY' | 'IMPACT'

export const SELLABLE_CHURCH_TIERS: SellableChurchTier[] = ['COMMUNITY', 'IMPACT']

export function isSellableChurchTier(value: unknown): value is SellableChurchTier {
  return value === 'COMMUNITY' || value === 'IMPACT'
}

/** The billing states the churches_billing_status_known CHECK allows. */
export type ChurchBillingStatus = 'NONE' | 'ACTIVE' | 'PAST_DUE' | 'CANCELED'

export function asChurchBillingStatus(value: string): ChurchBillingStatus {
  return value === 'ACTIVE' || value === 'PAST_DUE' || value === 'CANCELED' ? value : 'NONE'
}

/**
 * Member seats each paid plan grants, matching the "Up to N members" line
 * CHURCH_TIERS publishes. A plan's size is a promise on the pricing page, so
 * the seat cap the invite flow enforces (src/lib/church/seats.ts) follows it.
 */
export const SEATS_FOR_TIER: Record<SellableChurchTier, number> = {
  COMMUNITY: 500,
  IMPACT: 2000,
}

/**
 * Seats a church keeps once its subscription ends: the schema default every
 * new (pilot) church starts with. Existing members are never removed; only new
 * invitations beyond this are refused until the church subscribes again.
 */
export const UNSUBSCRIBED_SEATS = 50

/** A subscription that is live or in its grace period. */
export function hasLiveChurchSubscription(church: {
  billingStatus: string
  stripeSubscriptionId: string | null
}): boolean {
  const status = asChurchBillingStatus(church.billingStatus)
  return Boolean(church.stripeSubscriptionId) && (status === 'ACTIVE' || status === 'PAST_DUE')
}

/** Narrow a CHURCH_TIERS entry to a sellable id, or null for Enterprise. */
export function sellableIdOf(tier: ChurchTier): SellableChurchTier | null {
  return isSellableChurchTier(tier.id) ? tier.id : null
}

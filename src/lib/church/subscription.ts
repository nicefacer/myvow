/**
 * Church billing: a church administrator subscribes their congregation to a
 * published church plan (CHURCH_TIERS in src/lib/pricing.ts) through Stripe
 * Checkout, the same way a member subscribes to ChatRestore
 * (src/lib/ai-subscription.ts).
 *
 * The constraint that shapes it is the same one: a church plan is granted
 * ONLY by a signature-verified Stripe webhook. The checkout route starts a
 * session and nothing else; every write below is called from
 * src/lib/stripe-checkout.ts or src/app/api/webhooks/stripe/route.ts.
 *
 * Community and Impact are sold self-serve. Enterprise is priced "$799+" and
 * is agreed with each network, so it is not offered at checkout -- the
 * dashboard points those churches to a conversation instead.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import {
  SEATS_FOR_TIER,
  UNSUBSCRIBED_SEATS,
  type SellableChurchTier,
} from '@/lib/church/billing-plans'

export {
  SELLABLE_CHURCH_TIERS,
  SEATS_FOR_TIER,
  UNSUBSCRIBED_SEATS,
  asChurchBillingStatus,
  hasLiveChurchSubscription,
  isSellableChurchTier,
  type ChurchBillingStatus,
  type SellableChurchTier,
} from '@/lib/church/billing-plans'

/**
 * The Stripe recurring Price id for a church plan, from the environment.
 * Throws when unset so a misconfigured deploy fails loudly at checkout rather
 * than creating a session with an empty price.
 */
export function priceIdForChurchTier(tier: SellableChurchTier): string {
  const envKey =
    tier === 'COMMUNITY' ? 'STRIPE_PRICE_CHURCH_COMMUNITY' : 'STRIPE_PRICE_CHURCH_IMPACT'
  const priceId = process.env[envKey]
  if (!priceId) throw new Error(`${envKey} is not set; cannot start a church subscription checkout`)
  return priceId
}

/**
 * Grants (or renews) a church's plan. Called only from the signed
 * checkout.session.completed webhook. Idempotent: a redelivered event writes
 * the same state again.
 */
export async function activateChurchSubscription(input: {
  churchId: string
  tier: SellableChurchTier
  stripeCustomerId: string | null
  stripeSubscriptionId: string | null
}): Promise<void> {
  await prisma.church.updateMany({
    where: { id: input.churchId },
    data: {
      subscriptionTier: input.tier,
      maxMemberLicenses: SEATS_FOR_TIER[input.tier],
      billingStatus: 'ACTIVE',
      stripeCustomerId: input.stripeCustomerId,
      stripeSubscriptionId: input.stripeSubscriptionId,
    },
  })
}

/**
 * A failed renewal: the plan and seats stay in place (grace) and the status
 * flags PAST_DUE. updateMany no-ops for a subscription that is not a church's.
 */
export async function markChurchSubscriptionPastDue(stripeSubscriptionId: string): Promise<void> {
  await prisma.church.updateMany({
    where: { stripeSubscriptionId },
    data: { billingStatus: 'PAST_DUE' },
  })
}

/**
 * A renewal that succeeded after a failure (the card was updated, a retry
 * cleared) lifts PAST_DUE back to ACTIVE. Only PAST_DUE rows move, so an
 * ordinary monthly renewal writes nothing.
 */
export async function restoreChurchSubscription(stripeSubscriptionId: string): Promise<void> {
  await prisma.church.updateMany({
    where: { stripeSubscriptionId, billingStatus: 'PAST_DUE' },
    data: { billingStatus: 'ACTIVE' },
  })
}

/**
 * The subscription has ended (Stripe's customer.subscription.deleted). The
 * plan name stays on record so the dashboard can offer it again; the seat cap
 * returns to the unsubscribed allowance. No member is removed.
 */
export async function endChurchSubscription(stripeSubscriptionId: string): Promise<void> {
  await prisma.church.updateMany({
    where: { stripeSubscriptionId },
    data: {
      billingStatus: 'CANCELED',
      stripeSubscriptionId: null,
      maxMemberLicenses: UNSUBSCRIBED_SEATS,
    },
  })
}

/** The church plan a Stripe Price id sells, or null for any other Price. */
export function churchTierForPriceId(priceId: string | null | undefined): SellableChurchTier | null {
  if (!priceId) return null
  if (priceId === process.env.STRIPE_PRICE_CHURCH_COMMUNITY) return 'COMMUNITY'
  if (priceId === process.env.STRIPE_PRICE_CHURCH_IMPACT) return 'IMPACT'
  return null
}

/**
 * A plan switch made in the Stripe billing portal (customer.subscription.updated):
 * moves the church to the plan its subscription now bills for, with that
 * plan's seats. A subscription that is not a church's, or a Price that is not
 * a church plan, writes nothing.
 */
export async function syncChurchSubscriptionPlan(
  stripeSubscriptionId: string,
  priceId: string | null | undefined
): Promise<void> {
  const tier = churchTierForPriceId(priceId)
  if (!tier) return
  await prisma.church.updateMany({
    where: { stripeSubscriptionId },
    data: { subscriptionTier: tier, maxMemberLicenses: SEATS_FOR_TIER[tier] },
  })
}

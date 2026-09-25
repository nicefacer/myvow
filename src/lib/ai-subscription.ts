import { prismaElevated } from '@/lib/db-elevated'

// covenant_subscriptions is a Phase-1 RLS table (Slice 7). Every function
// here is called from system/service contexts (the signed Stripe webhook),
// never directly from a per-request, per-user handler with a userId/role to
// scope through withRls, so this stays on the elevated (BYPASSRLS) client
// deliberately.

/** The ChatRestore tiers that require payment. FREE/GUEST are not sold. */
export type PaidAiTier = 'STANDER' | 'MIRACLE'

export function isPaidAiTier(value: unknown): value is PaidAiTier {
  return value === 'STANDER' || value === 'MIRACLE'
}

/**
 * The Stripe recurring Price id for a tier, from the environment. Throws when
 * unset so a misconfigured deploy fails loudly at checkout time rather than
 * creating a Stripe session with an empty price.
 */
export function priceIdForTier(tier: PaidAiTier): string {
  const envKey = tier === 'STANDER' ? 'STRIPE_PRICE_STANDER' : 'STRIPE_PRICE_MIRACLE'
  const priceId = process.env[envKey]
  if (!priceId) throw new Error(`${envKey} is not set; cannot start an AI subscription checkout`)
  return priceId
}

/**
 * Grants (or renews) a user's paid tier. Called only from the signed Stripe
 * webhook. Idempotent: an upsert keyed on the unique userId, so a redelivered
 * checkout.session.completed sets the same state once.
 */
export async function activateAiSubscription(input: {
  userId: string
  tier: PaidAiTier
  stripeCustomerId: string | null
  stripeSubscriptionId: string | null
}): Promise<void> {
  await prismaElevated.covenantSubscription.upsert({
    where: { userId: input.userId },
    update: {
      tier: input.tier,
      status: 'ACTIVE',
      stripeId: input.stripeCustomerId,
      stripeSubId: input.stripeSubscriptionId,
      messageCount: 0,
      lastResetDate: new Date(),
    },
    create: {
      userId: input.userId,
      tier: input.tier,
      status: 'ACTIVE',
      stripeId: input.stripeCustomerId,
      stripeSubId: input.stripeSubscriptionId,
      messageCount: 0,
    },
  })
}

/**
 * A failed renewal. The tier is left in place (short grace) and the status
 * flags PAST_DUE. Matched by stripeSubId with updateMany, so an event for a
 * subscription we do not track simply changes nothing.
 */
export async function markAiSubscriptionPastDue(stripeSubscriptionId: string): Promise<void> {
  await prismaElevated.covenantSubscription.updateMany({
    where: { stripeSubId: stripeSubscriptionId },
    data: { status: 'PAST_DUE' },
  })
}

/**
 * The period-end downgrade. Stripe fires customer.subscription.deleted when a
 * cancel-at-period-end subscription actually ends; the tier drops to FREE.
 */
export async function downgradeAiSubscriptionToFree(stripeSubscriptionId: string): Promise<void> {
  await prismaElevated.covenantSubscription.updateMany({
    where: { stripeSubId: stripeSubscriptionId },
    data: { tier: 'FREE', status: 'CANCELED', stripeSubId: null },
  })
}

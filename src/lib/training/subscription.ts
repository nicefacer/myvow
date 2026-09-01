import crypto from 'crypto'
import { PrismaClient } from '@prisma/client'
import { hashTerms, validateAutoRenewalConsent, buildTrainingTerms } from '@/lib/pricing/rosca'
import type { PaymentGatewayAdapter } from '@/lib/escrow/gateway'

const prisma = new PrismaClient()

/** The published annual price. One product, one rate. */
export const TRAINING_ANNUAL_PRICE_CENTS = 14900

export async function createTrainingSubscription(input: {
  counselorId: string
  clientEmail: string
  acknowledged: boolean
  ipAddress: string | null
  userAgent: string | null
  successUrl: string
  cancelUrl: string
  gateway: PaymentGatewayAdapter
}): Promise<{ subscriptionId: string; checkoutUrl: string }> {
  // Built server-side from the same function the disclosure route serves, so
  // what the counselor saw and what is recorded cannot drift.
  const termsText = buildTrainingTerms({
    annualPriceCents: TRAINING_ANNUAL_PRICE_CENTS,
    currency: 'USD',
  })

  const consent = validateAutoRenewalConsent({
    termsText,
    termsHash: hashTerms(termsText),
    acknowledged: input.acknowledged,
  })
  if (consent.status === 'REJECTED') {
    throw new Error(`Training consent invalid: ${consent.reason}`)
  }

  const record = await prisma.trainingSubscription.create({
    data: {
      counselorId: input.counselorId,
      annualPriceCents: TRAINING_ANNUAL_PRICE_CENTS,
      currency: 'USD',
      // Replaced by the webhook once Stripe creates the real subscription.
      stripeSubscriptionId: `pending_${crypto.randomUUID()}`,
      consentTermsText: termsText,
      consentTermsHash: hashTerms(termsText),
      consentedAt: new Date(),
      consentIpAddress: input.ipAddress,
      consentUserAgent: input.userAgent,
    },
    select: { id: true },
  })

  const { checkoutUrl } = await input.gateway.createSubscriptionCheckout({
    subscriptionRecordId: record.id,
    monthlyAmountCents: TRAINING_ANNUAL_PRICE_CENTS,
    currency: 'USD',
    productName: 'MyVow professional training (annual)',
    clientEmail: input.clientEmail,
    successUrl: input.successUrl,
    cancelUrl: input.cancelUrl,
    // Without this the adapter defaults to monthly and would bill twelve
    // times over.
    interval: 'year',
  })

  return { subscriptionId: record.id, checkoutUrl }
}

/**
 * Stops future billing. One call, no retention flow -- ROSCA requires
 * cancellation to be at least as easy as signing up.
 */
export async function cancelTrainingSubscription(input: {
  subscriptionId: string
  gateway: PaymentGatewayAdapter
}): Promise<{ cancelEffectiveAt: Date | null }> {
  const sub = await prisma.trainingSubscription.findUnique({
    where: { id: input.subscriptionId },
    select: { id: true, stripeSubscriptionId: true, currentPeriodEnd: true, status: true },
  })
  if (!sub) throw new Error(`Unknown training subscription ${input.subscriptionId}`)
  if (sub.status === 'CANCELED') return { cancelEffectiveAt: sub.currentPeriodEnd }

  const { cancelAt } = await input.gateway.cancelSubscriptionAtPeriodEnd(sub.stripeSubscriptionId)
  const effective = cancelAt ?? sub.currentPeriodEnd

  await prisma.trainingSubscription.update({
    where: { id: sub.id },
    data: { status: 'CANCELED', canceledAt: new Date(), cancelEffectiveAt: effective },
  })

  return { cancelEffectiveAt: effective }
}

import crypto from 'crypto'
import { PrismaClient } from '@prisma/client'
import { splitFee } from '@/lib/escrow/money'
import { activePlatformFeeBps } from '@/lib/escrow/ledger'
import type { PaymentGatewayAdapter } from '@/lib/escrow/gateway'
import { validateAutoRenewalConsent, hashTerms } from '@/lib/pricing/rosca'

const prisma = new PrismaClient()

/**
 * Starts a monthly retainer.
 *
 * Refuses without valid consent evidence. A negative-option sale with no proof
 * of what the customer was shown is not defensible, so the subscription simply
 * cannot be created.
 */
export async function createRetainer(input: {
  subjectId: string
  counselorId: string
  serviceId: string
  monthlyPriceCents: number
  currency: string
  productName: string
  clientEmail: string
  termsText: string
  acknowledged: boolean
  ipAddress: string | null
  userAgent: string | null
  successUrl: string
  cancelUrl: string
  gateway: PaymentGatewayAdapter
}): Promise<{ subscriptionId: string; checkoutUrl: string }> {
  const consent = validateAutoRenewalConsent({
    termsText: input.termsText,
    termsHash: hashTerms(input.termsText),
    acknowledged: input.acknowledged,
  })
  if (consent.status === 'REJECTED') {
    throw new Error(`Retainer consent invalid: ${consent.reason}`)
  }

  const counselor = await prisma.counselor.findUnique({
    where: { id: input.counselorId },
    select: { isApproved: true, payoutsEnabled: true },
  })
  if (!counselor) throw new Error(`Unknown counselor ${input.counselorId}`)
  if (!counselor.isApproved) throw new Error('Counselor is not approved')
  if (!counselor.payoutsEnabled) {
    throw new Error('Counselor has not completed payout onboarding')
  }

  const record = await prisma.retainerSubscription.create({
    data: {
      subjectId: input.subjectId,
      counselorId: input.counselorId,
      serviceId: input.serviceId,
      monthlyPriceCents: input.monthlyPriceCents,
      currency: input.currency,
      // Replaced by the webhook once Stripe creates the real subscription.
      stripeSubscriptionId: `pending_${crypto.randomUUID()}`,
      consentTermsText: input.termsText,
      consentTermsHash: hashTerms(input.termsText),
      consentedAt: new Date(),
      consentIpAddress: input.ipAddress,
      consentUserAgent: input.userAgent,
    },
    select: { id: true },
  })

  const { checkoutUrl } = await input.gateway.createSubscriptionCheckout({
    subscriptionRecordId: record.id,
    monthlyAmountCents: input.monthlyPriceCents,
    currency: input.currency,
    productName: input.productName,
    clientEmail: input.clientEmail,
    successUrl: input.successUrl,
    cancelUrl: input.cancelUrl,
  })

  return { subscriptionId: record.id, checkoutUrl }
}

/**
 * Opens one billing period's escrow.
 *
 * The completion timestamps are set to the period end deliberately: that makes
 * the existing shouldAutoRelease fire at period close, and canFileClaim true
 * for the whole month, so the client has the entire period to raise a concern
 * and the counselor is paid in arrears without anyone pressing a button.
 *
 * Returns null when a period escrow already exists, so a redelivered invoice
 * webhook charges nobody twice.
 */
export async function openRetainerPeriod(input: {
  stripeSubscriptionId: string
  periodStart: Date
  periodEnd: Date
  amountCents: number
  invoiceRef: string
}): Promise<string | null> {
  const sub = await prisma.retainerSubscription.findUnique({
    where: { stripeSubscriptionId: input.stripeSubscriptionId },
    select: { id: true, subjectId: true, counselorId: true, serviceId: true, currency: true },
  })
  if (!sub) return null

  const existing = await prisma.escrowTransaction.findFirst({
    where: { retainerSubscriptionId: sub.id, retainerPeriodStart: input.periodStart },
    select: { id: true },
  })
  if (existing) return null

  const feeBps = await activePlatformFeeBps(sub.counselorId)
  const { platformTakeCents, counselorPayoutCents } = splitFee(input.amountCents, feeBps)

  const escrow = await prisma.escrowTransaction.create({
    data: {
      subjectId: sub.subjectId,
      counselorId: sub.counselorId,
      serviceId: sub.serviceId,
      sourceCurrency: sub.currency,
      targetCurrency: sub.currency,
      grossAmountSourceCents: input.amountCents,
      grossAmountTargetCents: input.amountCents,
      platformFeeBps: feeBps,
      platformTakeCents,
      counselorPayoutCents,
      gatewayPaymentRef: input.invoiceRef,
      gatewaySourceRef: input.invoiceRef,
      retainerSubscriptionId: sub.id,
      retainerPeriodStart: input.periodStart,
      retainerPeriodEnd: input.periodEnd,
      status: 'HELD',
      // The two lines that let the existing rules do all the work:
      // shouldAutoRelease fires at period close, and canFileClaim stays true
      // for the whole month.
      counselorCompletedAt: input.periodEnd,
      autoReleaseAt: input.periodEnd,
    },
    select: { id: true },
  })

  await prisma.retainerSubscription.update({
    where: { id: sub.id },
    data: { currentPeriodStart: input.periodStart, currentPeriodEnd: input.periodEnd },
  })

  return escrow.id
}

/**
 * Stops future billing.
 *
 * One call, no retention flow, no confirmation chain -- ROSCA requires
 * cancellation to be at least as easy as signing up. Effective at the end of
 * the period already paid for, so the client keeps the time they bought.
 */
export async function cancelRetainer(input: {
  subscriptionId: string
  gateway: PaymentGatewayAdapter
}): Promise<{ cancelEffectiveAt: Date | null }> {
  const sub = await prisma.retainerSubscription.findUnique({
    where: { id: input.subscriptionId },
    select: { id: true, stripeSubscriptionId: true, currentPeriodEnd: true, status: true },
  })
  if (!sub) throw new Error(`Unknown retainer ${input.subscriptionId}`)
  if (sub.status === 'CANCELED') return { cancelEffectiveAt: sub.currentPeriodEnd }

  const { cancelAt } = await input.gateway.cancelSubscriptionAtPeriodEnd(sub.stripeSubscriptionId)
  const effective = cancelAt ?? sub.currentPeriodEnd

  await prisma.retainerSubscription.update({
    where: { id: sub.id },
    data: { status: 'CANCELED', canceledAt: new Date(), cancelEffectiveAt: effective },
  })

  return { cancelEffectiveAt: effective }
}

import crypto from 'crypto'
import { PrismaClient } from '@prisma/client'
import { splitPackage } from '@/lib/pricing/packages'
import { splitFee } from '@/lib/escrow/money'
import { activePlatformFeeBps, refundEscrow } from '@/lib/escrow/ledger'
import type { PaymentGatewayAdapter } from '@/lib/escrow/gateway'

const prisma = new PrismaClient()

/**
 * Buys a course of sessions.
 *
 * One charge, then N ordinary escrow rows -- created only once payment
 * confirms, so an abandoned checkout leaves nothing to reconcile.
 */
export async function createPackagePurchase(input: {
  subjectId: string
  counselorId: string
  serviceId: string
  sessionCount: number
  totalCents: number
  currency: string
  productName: string
  clientEmail: string
  successUrl: string
  cancelUrl: string
  gateway: PaymentGatewayAdapter
}): Promise<{ purchaseId: string; checkoutUrl: string }> {
  const counselor = await prisma.counselor.findUnique({
    where: { id: input.counselorId },
    select: { isApproved: true, payoutsEnabled: true },
  })
  if (!counselor) throw new Error(`Unknown counselor ${input.counselorId}`)
  if (!counselor.isApproved) throw new Error('Counselor is not approved')
  if (!counselor.payoutsEnabled) {
    throw new Error('Counselor has not completed payout onboarding')
  }

  const purchase = await prisma.packagePurchase.create({
    data: {
      subjectId: input.subjectId,
      counselorId: input.counselorId,
      serviceId: input.serviceId,
      sessionCount: input.sessionCount,
      totalCents: input.totalCents,
      currency: input.currency,
      gatewayPaymentRef: `pending_${crypto.randomUUID()}`,
    },
    select: { id: true },
  })

  const { checkoutUrl, paymentRef } = await input.gateway.createCheckout({
    escrowId: purchase.id,
    amountCents: input.totalCents,
    currency: input.currency,
    productName: input.productName,
    clientEmail: input.clientEmail,
    successUrl: input.successUrl,
    cancelUrl: input.cancelUrl,
    // Routes the webhook to the package branch rather than the single-booking
    // one. See CheckoutRequest.kind.
    kind: 'counseling_package',
  })

  await prisma.packagePurchase.update({
    where: { id: purchase.id },
    data: { gatewayPaymentRef: paymentRef },
  })

  return { purchaseId: purchase.id, checkoutUrl }
}

/**
 * Creates the session escrows once payment confirms.
 *
 * Idempotent: if rows already exist for this purchase it does nothing and
 * returns 0, so a redelivered webhook cannot double the sessions.
 */
export async function materializePackageSessions(purchaseId: string): Promise<number> {
  const purchase = await prisma.packagePurchase.findUnique({
    where: { id: purchaseId },
    select: {
      id: true,
      subjectId: true,
      counselorId: true,
      serviceId: true,
      sessionCount: true,
      totalCents: true,
      currency: true,
      gatewayPaymentRef: true,
    },
  })
  if (!purchase) throw new Error(`Unknown package purchase ${purchaseId}`)

  const existing = await prisma.escrowTransaction.count({
    where: { packagePurchaseId: purchase.id },
  })
  if (existing > 0) return 0

  const feeBps = await activePlatformFeeBps(purchase.counselorId)
  const parts = splitPackage(purchase.totalCents, purchase.sessionCount)

  await prisma.$transaction(async (tx) => {
    for (const [index, sessionCents] of parts.entries()) {
      const { platformTakeCents, counselorPayoutCents } = splitFee(sessionCents, feeBps)
      await tx.escrowTransaction.create({
        data: {
          subjectId: purchase.subjectId,
          counselorId: purchase.counselorId,
          serviceId: purchase.serviceId,
          sourceCurrency: purchase.currency,
          targetCurrency: purchase.currency,
          grossAmountSourceCents: sessionCents,
          grossAmountTargetCents: sessionCents,
          platformFeeBps: feeBps,
          platformTakeCents,
          counselorPayoutCents,
          // Synthetic so the unique constraint holds; gatewaySourceRef keeps
          // the real one for refunds.
          gatewayPaymentRef: `${purchase.gatewayPaymentRef}#${index + 1}`,
          gatewaySourceRef: purchase.gatewayPaymentRef,
          packagePurchaseId: purchase.id,
          packageSessionIndex: index + 1,
          // Payment has already confirmed, so these open as HELD rather than
          // each going through PENDING_PAYMENT separately.
          status: 'HELD',
        },
      })
    }

    await tx.packagePurchase.update({
      where: { id: purchase.id },
      data: { status: 'ACTIVE' },
    })
  })

  return parts.length
}

/**
 * Refunds every session not yet delivered.
 *
 * Unused sessions never expire and are refundable on request: several states
 * treat prepaid service contracts as carrying cancellation rights, and holding
 * money for counseling that never happened is indefensible regardless.
 *
 * Delivered and disputed sessions are left alone.
 */
export async function refundUnusedSessions(input: {
  purchaseId: string
  gateway: PaymentGatewayAdapter
}): Promise<{ refundedSessions: number; refundedCents: number }> {
  const unused = await prisma.escrowTransaction.findMany({
    where: {
      packagePurchaseId: input.purchaseId,
      status: 'HELD',
      counselorCompletedAt: null,
    },
    select: { id: true, grossAmountSourceCents: true },
    orderBy: { packageSessionIndex: 'asc' },
  })

  let refundedCents = 0
  for (const session of unused) {
    await refundEscrow({
      escrowId: session.id,
      refundBps: 10_000,
      action: 'PACKAGE_UNUSED_REFUND',
      // The client asks for their own unused sessions back; this is not an
      // administrative intervention.
      actorClass: 'CLIENT',
      gateway: input.gateway,
    })
    refundedCents += session.grossAmountSourceCents
  }

  if (unused.length > 0) {
    await prisma.packagePurchase.update({
      where: { id: input.purchaseId },
      data: { status: 'REFUNDED' },
    })
  }

  return { refundedSessions: unused.length, refundedCents }
}

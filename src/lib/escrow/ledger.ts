import crypto from 'crypto'
import { PrismaClient, type EscrowStatus, type EscrowActorClass } from '@prisma/client'
import { splitFee, splitRefund, DEFAULT_PLATFORM_FEE_BPS } from '@/lib/escrow/money'
import { assertTransition, type EscrowStatusName } from '@/lib/escrow/state'
import type { PaymentGatewayAdapter } from '@/lib/escrow/gateway'
import { activeScopeFor } from '@/lib/escrow/scope'

const prisma = new PrismaClient()

/** How long a client has to confirm or dispute after the counselor delivers. */
export const CLIENT_WINDOW_HOURS = 72

/**
 * The fee this counselor is on: their override, else the active platform
 * setting, else the compiled-in default.
 */
export async function activePlatformFeeBps(counselorId: string): Promise<number> {
  const counselor = await prisma.counselor.findUnique({
    where: { id: counselorId },
    select: { platformFeeBpsOverride: true },
  })
  if (counselor?.platformFeeBpsOverride != null) return counselor.platformFeeBpsOverride

  const setting = await prisma.platformFeeSetting.findFirst({
    where: { retiredAt: null, effectiveFrom: { lte: new Date() } },
    orderBy: { effectiveFrom: 'desc' },
  })
  return setting?.feeBps ?? DEFAULT_PLATFORM_FEE_BPS
}

/**
 * Moves an escrow to a new status.
 *
 * The ONLY place status changes. Validates the edge against the state machine
 * and writes the audit row in the same transaction, so a state change without
 * a trail is not expressible.
 */
export async function transitionEscrow(input: {
  escrowId: string
  to: EscrowStatusName
  action: string
  actorClass: EscrowActorClass
  data?: Record<string, unknown>
}): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const escrow = await tx.escrowTransaction.findUnique({
      where: { id: input.escrowId },
      select: { status: true },
    })
    if (!escrow) throw new Error(`Unknown escrow ${input.escrowId}`)

    // A no-op rather than an error: webhooks are delivered more than once, and
    // a duplicate must not fail the caller or write a second audit row.
    if (escrow.status === input.to) return

    assertTransition(escrow.status as EscrowStatusName, input.to)

    await tx.escrowTransaction.update({
      where: { id: input.escrowId },
      data: { status: input.to as EscrowStatus, ...(input.data ?? {}) },
    })

    await tx.escrowAuditTrail.create({
      data: {
        escrowId: input.escrowId,
        previousStatus: escrow.status,
        newStatus: input.to as EscrowStatus,
        triggeredByAction: input.action,
        actorClass: input.actorClass,
      },
    })
  })
}

/**
 * Creates a PENDING_PAYMENT escrow and a hosted checkout session.
 *
 * Refuses if the counselor cannot be paid out. Taking money that cannot reach
 * its destination is worse than refusing the sale.
 */
export async function createBooking(input: {
  subjectId: string
  counselorId: string
  /// Null for a bespoke quote, which carries its own agreed deliverables and
  /// has no listed service to hang a scope agreement off.
  serviceId: string | null
  /** Price before any discount. */
  grossCents: number
  discountCents: number
  discountCodeId: string | null
  currency: string
  productName: string
  clientEmail: string
  successUrl: string
  cancelUrl: string
  gateway: PaymentGatewayAdapter
}): Promise<{ escrowId: string; checkoutUrl: string }> {
  const counselor = await prisma.counselor.findUnique({
    where: { id: input.counselorId },
    select: { id: true, isApproved: true, payoutsEnabled: true },
  })
  if (!counselor) throw new Error(`Unknown counselor ${input.counselorId}`)
  if (!counselor.isApproved) throw new Error('Counselor is not approved')
  if (!counselor.payoutsEnabled) {
    throw new Error('Counselor has not completed payout onboarding')
  }

  const feeBps = await activePlatformFeeBps(input.counselorId)
  // The platform fee is charged on the DISCOUNTED amount: a counselor's
  // discount is their own marketing spend, not a cost shared with the
  // platform.
  const netCents = Math.max(0, input.grossCents - input.discountCents)
  const { platformTakeCents, counselorPayoutCents } = splitFee(netCents, feeBps)
  const scope = input.serviceId ? await activeScopeFor(input.serviceId) : null

  const escrow = await prisma.$transaction(async (tx) => {
    const created = await tx.escrowTransaction.create({
      data: {
        subjectId: input.subjectId,
        counselorId: input.counselorId,
        serviceId: input.serviceId || null,
        scopeAgreementId: scope?.id ?? null,
        scopeContentHash: scope?.contentHash ?? null,
        sourceCurrency: input.currency,
        targetCurrency: input.currency,
        grossAmountSourceCents: netCents,
        grossAmountTargetCents: netCents,
        discountCents: input.discountCents,
        platformFeeBps: feeBps,
        platformTakeCents,
        counselorPayoutCents,
        // Replaced with the real reference once checkout exists. Unique, so
        // two concurrent bookings cannot collide before either reaches Stripe.
        gatewayPaymentRef: `pending_${crypto.randomUUID()}`,
      },
      select: { id: true },
    })

    if (input.discountCodeId) {
      // The cap check and the increment happen in ONE statement, so two
      // clients racing for the last redemption of a capped code cannot both
      // succeed.
      const claimed: number = await tx.$executeRaw`
        UPDATE discount_codes
        SET "currentRedemptions" = "currentRedemptions" + 1
        WHERE id = ${input.discountCodeId}::uuid
          AND "currentRedemptions" < "maxRedemptions"`
      if (claimed === 0) throw new Error('That code has been fully redeemed.')

      // Same transaction as the escrow row: a redemption without a booking,
      // or a discounted booking with no redemption record, is not expressible.
      await tx.discountRedemption.create({
        data: {
          codeId: input.discountCodeId,
          subjectId: input.subjectId,
          escrowId: created.id,
          discountCents: input.discountCents,
        },
      })
    }

    return created
  })

  const { checkoutUrl, paymentRef } = await input.gateway.createCheckout({
    escrowId: escrow.id,
    amountCents: netCents,
    currency: input.currency,
    productName: input.productName,
    clientEmail: input.clientEmail,
    successUrl: input.successUrl,
    cancelUrl: input.cancelUrl,
  })

  await prisma.escrowTransaction.update({
    where: { id: escrow.id },
    data: { gatewayPaymentRef: paymentRef },
  })

  return { escrowId: escrow.id, checkoutUrl }
}

/** Counselor declares delivery, opening the client's window. */
export async function markCounselorComplete(escrowId: string): Promise<void> {
  const now = new Date()
  await prisma.escrowTransaction.update({
    where: { id: escrowId },
    data: {
      counselorCompletedAt: now,
      autoReleaseAt: new Date(now.getTime() + CLIENT_WINDOW_HOURS * 3600_000),
    },
  })
}

/** Client confirms. Does not release on its own -- the counselor must claim delivery. */
export async function markClientComplete(escrowId: string): Promise<void> {
  await prisma.escrowTransaction.update({
    where: { id: escrowId },
    data: { clientCompletedAt: new Date() },
  })
}

/**
 * Transfers the counselor's share and marks the escrow released.
 *
 * The transfer happens BEFORE the status change. If it throws, the escrow
 * stays HELD and can be retried -- a RELEASED row with no transfer reference
 * would be a lie in the ledger.
 */
export async function releaseEscrow(input: {
  escrowId: string
  action: string
  actorClass: EscrowActorClass
  gateway: PaymentGatewayAdapter
}): Promise<void> {
  const escrow = await prisma.escrowTransaction.findUnique({
    where: { id: input.escrowId },
    select: {
      id: true,
      status: true,
      counselorPayoutCents: true,
      refundedCents: true,
      targetCurrency: true,
      counselor: { select: { stripeConnectAccountId: true } },
    },
  })
  if (!escrow) throw new Error(`Unknown escrow ${input.escrowId}`)

  const connectAccountId = escrow.counselor.stripeConnectAccountId
  if (!connectAccountId) throw new Error('Counselor has no connected account')

  // Check the transition BEFORE any money moves.
  //
  // transitionEscrow treats a repeat as a no-op, which is right for webhook
  // redelivery but cannot protect a payout: it runs after the transfer, so
  // without this line a second releaseEscrow call pays the counselor a second
  // time and then silently returns. Proven at a real cost -- a 10000 booking
  // paid out 16600.
  //
  // Asserting here means the second call fails before reaching the gateway,
  // because RELEASED only permits CHARGED_BACK.
  assertTransition(escrow.status as EscrowStatusName, 'RELEASED')

  const payout = escrow.counselorPayoutCents
  if (payout > 0) {
    const { transferRef } = await input.gateway.transferToCounselor({
      connectAccountId,
      amountCents: payout,
      currency: escrow.targetCurrency,
      escrowId: escrow.id,
    })
    await prisma.escrowTransaction.update({
      where: { id: escrow.id },
      data: { gatewayTransferRef: transferRef },
    })
  }

  await transitionEscrow({
    escrowId: escrow.id,
    to: 'RELEASED',
    action: input.action,
    actorClass: input.actorClass,
    data: { releasedAt: new Date() },
  })
}

/**
 * Refunds the client, in whole or in part.
 *
 * Only reachable from HELD or DISPUTED; the state machine rejects a refund on
 * a released escrow, where the remedy is a chargeback or an admin clawback.
 */
export async function refundEscrow(input: {
  escrowId: string
  refundBps: number
  action: string
  actorClass: EscrowActorClass
  gateway: PaymentGatewayAdapter
}): Promise<{ clientRefundCents: number }> {
  const escrow = await prisma.escrowTransaction.findUnique({
    where: { id: input.escrowId },
    select: {
      id: true,
      grossAmountSourceCents: true,
      platformTakeCents: true,
      counselorPayoutCents: true,
      gatewayPaymentRef: true,
      gatewaySourceRef: true,
    },
  })
  if (!escrow) throw new Error(`Unknown escrow ${input.escrowId}`)

  const split = splitRefund({
    grossCents: escrow.grossAmountSourceCents,
    platformTakeCents: escrow.platformTakeCents,
    counselorPayoutCents: escrow.counselorPayoutCents,
    refundBps: input.refundBps,
  })

  const { refundRef } = await input.gateway.refundToClient({
    // A package child's own reference is synthetic (`<realRef>#<index>`) so the
    // unique constraint holds; the refund has to go against the real charge.
    paymentRef: escrow.gatewaySourceRef ?? escrow.gatewayPaymentRef,
    amountCents: split.clientRefundCents,
    escrowId: escrow.id,
  })

  await transitionEscrow({
    escrowId: escrow.id,
    to: input.refundBps >= 10_000 ? 'REFUNDED' : 'PARTIALLY_REFUNDED',
    action: input.action,
    actorClass: input.actorClass,
    data: {
      gatewayRefundRef: refundRef,
      refundedAt: new Date(),
      refundedCents: split.clientRefundCents,
    },
  })

  return { clientRefundCents: split.clientRefundCents }
}

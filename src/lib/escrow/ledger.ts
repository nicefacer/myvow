import crypto from 'crypto'
import { type EscrowStatus, type EscrowActorClass, type Prisma } from '@prisma/client'
import {
  splitFee,
  splitRefund,
  settleProcessorFee,
  DEFAULT_PLATFORM_FEE_BPS,
} from '@/lib/escrow/money'
import { assertTransition, type EscrowStatusName } from '@/lib/escrow/state'
import type { PaymentGatewayAdapter } from '@/lib/escrow/gateway'
import { recordProcessorFee } from '@/lib/escrow/processor-fee'
import { activeScopeFor } from '@/lib/escrow/scope'
import { prisma } from '@/lib/prisma'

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
 *
 * Returns true if THIS call changed the status, false if the escrow was
 * already in the target status. Callers that move money after a transition
 * (release, the remainder of a partial refund) pay only on true, so two
 * callers racing to the same status pay once.
 *
 * The write is a compare-and-swap on the status that was read. A plain
 * read-then-update lets two concurrent callers both pass the read, both
 * write, and both append an audit row; here the second matches zero rows.
 */
export async function transitionEscrow(input: {
  escrowId: string
  to: EscrowStatusName
  action: string
  actorClass: EscrowActorClass
  data?: Record<string, unknown>
}): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const escrow = await tx.escrowTransaction.findUnique({
      where: { id: input.escrowId },
      select: { status: true },
    })
    if (!escrow) throw new Error(`Unknown escrow ${input.escrowId}`)

    // A no-op rather than an error: webhooks are delivered more than once, and
    // a duplicate must not fail the caller or write a second audit row.
    if (escrow.status === input.to) return false

    assertTransition(escrow.status as EscrowStatusName, input.to)

    const moved = await tx.escrowTransaction.updateMany({
      where: { id: input.escrowId, status: escrow.status },
      data: {
        status: input.to as EscrowStatus,
        ...(input.data ?? {}),
      } as Prisma.EscrowTransactionUpdateManyMutationInput,
    })
    if (moved.count === 0) {
      // Someone else moved it between the read and the write. If they moved
      // it where this call was going, this call is the duplicate.
      const now = await tx.escrowTransaction.findUnique({
        where: { id: input.escrowId },
        select: { status: true },
      })
      if (now?.status === input.to) return false
      throw new Error(
        `Escrow ${input.escrowId} changed status concurrently (now ${now?.status}); ` +
          `${escrow.status} -> ${input.to} was not applied`
      )
    }

    await tx.escrowAuditTrail.create({
      data: {
        escrowId: input.escrowId,
        previousStatus: escrow.status,
        newStatus: input.to as EscrowStatus,
        triggeredByAction: input.action,
        actorClass: input.actorClass,
      },
    })
    return true
  })
}

/**
 * Raised when a payout cannot be computed because the processor's fee is not
 * yet on the escrow. The escrow is left exactly as it was, so the hourly
 * release cron simply tries again.
 */
export class ProcessorFeeNotRecordedError extends Error {
  constructor(escrowId: string) {
    super(
      `Processor fee for escrow ${escrowId} is not recorded yet; nothing was paid and ` +
        'the escrow stays releasable.'
    )
    this.name = 'ProcessorFeeNotRecordedError'
  }
}

/**
 * What the counselor is paid from what they retain, net of the processor fee.
 *
 * Reads the recorded fee, fetching it from the gateway if the settlement
 * webhook has not written it. Never estimates: with no recorded fee there is
 * no payout figure, so this throws and the caller moves no money.
 *
 * The one exception is a counselor who retains nothing (a full refund): they
 * bear none of the fee under `settleProcessorFee`, so their figure is known
 * without it and a full refund is never held up waiting for the processor.
 */
async function settleCounselorPayout(input: {
  escrow: {
    id: string
    targetCurrency: string
    processorFeeCents: number | null
    processorFeeCurrency: string | null
  }
  counselorRetainedCents: number
  refundBps: number
  gateway: PaymentGatewayAdapter
}): Promise<ReturnType<typeof settleProcessorFee>> {
  const { escrow } = input
  if (input.counselorRetainedCents === 0) {
    return {
      counselorProcessorFeeCents: 0,
      platformProcessorFeeCents: escrow.processorFeeCents ?? 0,
      counselorPayoutCents: 0,
    }
  }

  const fee =
    escrow.processorFeeCents !== null && escrow.processorFeeCurrency !== null
      ? {
          processorFeeCents: escrow.processorFeeCents,
          processorFeeCurrency: escrow.processorFeeCurrency,
        }
      : await recordProcessorFee({ escrowId: escrow.id, gateway: input.gateway })
  if (!fee) throw new ProcessorFeeNotRecordedError(escrow.id)

  if (fee.processorFeeCurrency.toUpperCase() !== escrow.targetCurrency.toUpperCase()) {
    throw new Error(
      `Escrow ${escrow.id} pays out in ${escrow.targetCurrency} but its processor fee is in ` +
        `${fee.processorFeeCurrency}; nothing was paid`
    )
  }

  const settled = settleProcessorFee({
    counselorRetainedCents: input.counselorRetainedCents,
    processorFeeCents: fee.processorFeeCents,
    refundBps: input.refundBps,
  })

  // The fee-larger-than-share case. Not an error -- the counselor's payout
  // floors at zero and the platform bears the rest, by decision -- but it is
  // a cost the platform should see, so it is logged.
  const nominal =
    fee.processorFeeCents - Math.floor((fee.processorFeeCents * input.refundBps) / 10_000)
  if (settled.counselorProcessorFeeCents < nominal) {
    console.warn('[escrow] processor fee exceeds the counselor share; platform bears the excess', {
      escrowId: escrow.id,
      processorFeeCents: fee.processorFeeCents,
      counselorRetainedCents: input.counselorRetainedCents,
      platformBearsCents: nominal - settled.counselorProcessorFeeCents,
    })
  }
  return settled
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
        // The processor that will take the charge. Release reads the fee
        // from, and pays through, this processor and no other.
        paymentGateway: input.gateway.gatewayId,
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
    kind: 'counseling_session',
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
 * Settles the counselor's payout, marks the escrow released, and transfers.
 *
 * The payout is computed HERE, from what is recorded on the row:
 *   counselor = gross - platform take - processor fee
 * where the take was fixed at booking and the fee is the processor's actual
 * charge, recorded once the charge settled. If the fee is not recorded (and
 * the processor cannot supply it now), nothing is paid and the escrow is left
 * untouched for the hourly cron to retry.
 *
 * Every check that can refuse happens BEFORE the status changes, so a refusal
 * leaves the escrow genuinely retryable rather than RELEASED with nothing
 * sent.
 */
export async function releaseEscrow(input: {
  escrowId: string
  action: string
  actorClass: EscrowActorClass
  gateway: PaymentGatewayAdapter
}): Promise<{ transferredCents: number }> {
  const escrow = await prisma.escrowTransaction.findUnique({
    where: { id: input.escrowId },
    select: {
      id: true,
      status: true,
      paymentGateway: true,
      counselorPayoutCents: true,
      targetCurrency: true,
      processorFeeCents: true,
      processorFeeCurrency: true,
      counselor: { select: { stripeConnectAccountId: true } },
    },
  })
  if (!escrow) throw new Error(`Unknown escrow ${input.escrowId}`)

  // Reject an illegal transition early, for the clear error message: an
  // unfunded or already-released escrow is named as such, before any fee
  // lookup. It is NOT what makes the payout safe -- the compare-and-swap in
  // transitionEscrow is.
  assertTransition(escrow.status as EscrowStatusName, 'RELEASED')

  if (escrow.paymentGateway !== input.gateway.gatewayId) {
    throw new Error(
      `Escrow ${escrow.id} was charged through ${escrow.paymentGateway}; it cannot be paid ` +
        `through ${input.gateway.gatewayId}`
    )
  }

  const connectAccountId = escrow.counselor.stripeConnectAccountId
  if (!connectAccountId) throw new Error('Counselor has no connected account')

  const settled = await settleCounselorPayout({
    escrow,
    counselorRetainedCents: escrow.counselorPayoutCents,
    refundBps: 0,
    gateway: input.gateway,
  })
  const payout = settled.counselorPayoutCents

  // Checked before the claim, deliberately. After the claim the row is
  // already RELEASED; refusing to transfer then would strand it with a null
  // transfer ref. Costs one Stripe call per release; releases run hourly in
  // batches of at most 200, and the alternative is a stranded row.
  if (payout > 0) {
    const ready = await input.gateway.isPayoutReady(connectAccountId)
    if (!ready) {
      throw new Error(
        `Counselor cannot currently receive payouts; escrow ${escrow.id} stays held.`
      )
    }
  }

  // Claim the release atomically, BEFORE any money moves. The cron job, the
  // complete route and the dispute resolver can all decide to release the
  // same escrow within milliseconds; transitionEscrow's compare-and-swap lets
  // exactly one of them change the status (and write the one audit row), and
  // only that one transfers. The settled figures are written in the same
  // statement, so a stranded payout still states what it should have been.
  const claimed = await transitionEscrow({
    escrowId: escrow.id,
    to: 'RELEASED',
    action: input.action,
    actorClass: input.actorClass,
    data: {
      releasedAt: new Date(),
      counselorProcessorFeeCents: settled.counselorProcessorFeeCents,
      counselorTransferCents: payout,
    },
  })
  if (!claimed) {
    throw new Error(`Escrow ${escrow.id} was already claimed for release by another caller.`)
  }

  // Money moves only after the claim is won.
  //
  // The trade this makes: if the transfer fails here, the escrow is RELEASED
  // with gatewayTransferRef still null -- stuck, but detectable and payable by
  // hand, for exactly counselorTransferCents. The alternative ordering risks
  // paying twice. For money, a payout that needs chasing beats one that
  // happened twice.
  //
  // Find any such rows with:
  //   SELECT id, "counselorTransferCents" FROM escrow_transactions
  //   WHERE status IN ('RELEASED', 'PARTIALLY_REFUNDED')
  //     AND "gatewayTransferRef" IS NULL AND "counselorTransferCents" > 0;
  if (payout > 0) {
    await transferAndRecord({
      escrowId: escrow.id,
      connectAccountId,
      amountCents: payout,
      currency: escrow.targetCurrency,
      gateway: input.gateway,
    })
  }
  return { transferredCents: payout }
}

async function transferAndRecord(input: {
  escrowId: string
  connectAccountId: string
  amountCents: number
  currency: string
  gateway: PaymentGatewayAdapter
}): Promise<void> {
  const { transferRef } = await input.gateway.transferToCounselor({
    connectAccountId: input.connectAccountId,
    amountCents: input.amountCents,
    currency: input.currency,
    escrowId: input.escrowId,
  })
  await prisma.escrowTransaction.update({
    where: { id: input.escrowId },
    data: { gatewayTransferRef: transferRef },
  })
}

/**
 * Refunds the client, in whole or in part.
 *
 * Only reachable from HELD or DISPUTED; the state machine rejects a refund on
 * a released escrow, where the remedy is a chargeback or an admin clawback.
 * The edge is checked BEFORE the refund is issued, so an illegal request moves
 * no money.
 *
 * The client's refund and the two givebacks come from `splitRefund`. The
 * processor keeps its fee on a refunded charge, and who bears it follows
 * `settleProcessorFee`: the counselor bears the fee on the part of the charge
 * they keep, the platform bears it on the part refunded. On a full refund the
 * counselor keeps nothing and bears nothing.
 *
 * A partial refund pays the counselor what they keep (net of their part of
 * the fee), once, in the same claim as the status change -- a partially
 * refunded escrow has no later release. So a partial refund needs the fee
 * recorded and the counselor able to receive payouts, and is refused (with no
 * money moved) until both hold.
 */
export async function refundEscrow(input: {
  escrowId: string
  refundBps: number
  action: string
  actorClass: EscrowActorClass
  gateway: PaymentGatewayAdapter
}): Promise<{ clientRefundCents: number; counselorTransferCents: number }> {
  if (!Number.isInteger(input.refundBps) || input.refundBps < 1 || input.refundBps > 10_000) {
    // Zero is a release, not a refund; the caller must choose which.
    throw new Error(`refundBps must be an integer from 1 to 10000, got ${input.refundBps}`)
  }

  const escrow = await prisma.escrowTransaction.findUnique({
    where: { id: input.escrowId },
    select: {
      id: true,
      status: true,
      paymentGateway: true,
      grossAmountSourceCents: true,
      platformTakeCents: true,
      counselorPayoutCents: true,
      targetCurrency: true,
      processorFeeCents: true,
      processorFeeCurrency: true,
      gatewayPaymentRef: true,
      gatewaySourceRef: true,
      counselor: { select: { stripeConnectAccountId: true } },
    },
  })
  if (!escrow) throw new Error(`Unknown escrow ${input.escrowId}`)

  const to: EscrowStatusName = input.refundBps >= 10_000 ? 'REFUNDED' : 'PARTIALLY_REFUNDED'
  assertTransition(escrow.status as EscrowStatusName, to)

  if (escrow.paymentGateway !== input.gateway.gatewayId) {
    throw new Error(
      `Escrow ${escrow.id} was charged through ${escrow.paymentGateway}; it cannot be refunded ` +
        `through ${input.gateway.gatewayId}`
    )
  }

  const split = splitRefund({
    grossCents: escrow.grossAmountSourceCents,
    platformTakeCents: escrow.platformTakeCents,
    counselorPayoutCents: escrow.counselorPayoutCents,
    refundBps: input.refundBps,
  })

  const settled = await settleCounselorPayout({
    escrow,
    counselorRetainedCents: escrow.counselorPayoutCents - split.counselorGivebackCents,
    refundBps: input.refundBps,
    gateway: input.gateway,
  })
  const payout = settled.counselorPayoutCents

  const connectAccountId = escrow.counselor.stripeConnectAccountId
  if (payout > 0) {
    if (!connectAccountId) {
      throw new Error(`Counselor has no connected account; escrow ${escrow.id} was not refunded`)
    }
    if (!(await input.gateway.isPayoutReady(connectAccountId))) {
      throw new Error(
        `Counselor cannot currently receive payouts; escrow ${escrow.id} was not refunded, ` +
          'because the part they keep could not then be paid.'
      )
    }
  }

  const { refundRef } = await input.gateway.refundToClient({
    // A package child's own reference is synthetic (`<realRef>#<index>`) so the
    // unique constraint holds; the refund has to go against the real charge.
    paymentRef: escrow.gatewaySourceRef ?? escrow.gatewayPaymentRef,
    amountCents: split.clientRefundCents,
    escrowId: escrow.id,
  })

  const claimed = await transitionEscrow({
    escrowId: escrow.id,
    to,
    action: input.action,
    actorClass: input.actorClass,
    data: {
      gatewayRefundRef: refundRef,
      refundedAt: new Date(),
      refundedCents: split.clientRefundCents,
      counselorProcessorFeeCents: settled.counselorProcessorFeeCents,
      counselorTransferCents: payout,
    },
  })

  // Only the caller that made the change pays the counselor. A duplicate
  // (double-submitted resolution) found the refund already issued -- the
  // gateway's idempotency key returns the same refund -- and pays nothing.
  if (claimed && payout > 0 && connectAccountId) {
    await transferAndRecord({
      escrowId: escrow.id,
      connectAccountId,
      amountCents: payout,
      currency: escrow.targetCurrency,
      gateway: input.gateway,
    })
  }

  return { clientRefundCents: split.clientRefundCents, counselorTransferCents: payout }
}

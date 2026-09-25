import { apportionFee } from '@/lib/escrow/money'
import type { PaymentGatewayAdapter } from '@/lib/escrow/gateway'
import { prisma } from '@/lib/prisma'

/**
 * Records the payment processor's ACTUAL fee against the escrows a charge
 * funded.
 *
 * The counselor's payout is net of this fee (17% platform take plus the
 * processor's fee, both deducted from the counselor), and the fee is not
 * knowable at booking -- it varies by card brand, country, currency and
 * processor. So it is read from the processor once the charge settles and
 * written here, and release settles the payout from what was written.
 *
 * Called from two places: the settlement webhooks, so the fee is on the row
 * early, and release itself, so a webhook that failed or arrived before the
 * processor had the fee is simply retried on the next release attempt.
 *
 * Returns the fee recorded for THIS escrow, or null if the processor has not
 * settled it yet. Throws when the processor cannot report it at all, or when
 * what it reports does not match the ledger -- both mean a counselor's payout
 * cannot be computed, and release must not guess.
 */
export async function recordProcessorFee(input: {
  escrowId: string
  gateway: PaymentGatewayAdapter
  now?: Date
}): Promise<{ processorFeeCents: number; processorFeeCurrency: string } | null> {
  const escrow = await prisma.escrowTransaction.findUnique({
    where: { id: input.escrowId },
    select: {
      id: true,
      status: true,
      paymentGateway: true,
      gatewayPaymentRef: true,
      gatewaySourceRef: true,
      processorFeeCents: true,
      processorFeeCurrency: true,
    },
  })
  if (!escrow) throw new Error(`Unknown escrow ${input.escrowId}`)

  if (escrow.processorFeeCents !== null && escrow.processorFeeCurrency !== null) {
    return {
      processorFeeCents: escrow.processorFeeCents,
      processorFeeCurrency: escrow.processorFeeCurrency,
    }
  }
  // Nothing has been charged yet, so there is no fee to read.
  if (escrow.status === 'PENDING_PAYMENT') return null

  if (escrow.paymentGateway !== input.gateway.gatewayId) {
    throw new Error(
      `Escrow ${escrow.id} was charged through ${escrow.paymentGateway}; ` +
        `the ${input.gateway.gatewayId} adapter cannot read its fee`
    )
  }

  // A package child's own reference is synthetic (`<realRef>#<n>`); the fee
  // belongs to the real charge.
  const chargeRef = escrow.gatewaySourceRef ?? escrow.gatewayPaymentRef
  if (chargeRef.startsWith('pending_')) return null

  const reported = await input.gateway.settledProcessorFee(chargeRef)
  if (reported.status === 'pending') return null
  if (reported.status === 'unsupported') {
    throw new Error(
      `Processor fee for escrow ${escrow.id} cannot be read: ${reported.reason}. ` +
        'It stays unpaid until the fee is recorded.'
    )
  }

  // Every escrow this one charge funded: a single session, or all of a
  // package's sessions. Ordered so the apportionment is deterministic.
  const siblings = await prisma.escrowTransaction.findMany({
    where: { OR: [{ gatewayPaymentRef: chargeRef }, { gatewaySourceRef: chargeRef }] },
    select: {
      id: true,
      grossAmountSourceCents: true,
      targetCurrency: true,
      sourceCurrency: true,
      processorFeeCents: true,
    },
    orderBy: [{ packageSessionIndex: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
  })

  const feeCurrency = reported.feeCurrency.toUpperCase()
  const chargeCurrency = reported.chargeCurrency.toUpperCase()
  for (const s of siblings) {
    // A fee in another currency cannot be deducted from this payout without a
    // conversion rate, and the ledger has no authoritative one. Refused.
    if (
      s.targetCurrency.toUpperCase() !== feeCurrency ||
      s.sourceCurrency.toUpperCase() !== chargeCurrency
    ) {
      throw new Error(
        `Escrow ${s.id} is in ${s.targetCurrency} but the processor charged in ` +
          `${chargeCurrency} and took its fee in ${feeCurrency}; the fee is not recorded`
      )
    }
  }

  // The charge must be exactly what the ledger holds for it. Anything else
  // (a partial capture, a credit applied to an invoice, a reference that
  // matched the wrong rows) means the fee would be attributed to money the
  // ledger does not describe.
  const ledgerTotal = siblings.reduce((sum, s) => sum + s.grossAmountSourceCents, 0)
  if (ledgerTotal !== reported.chargeAmountCents) {
    throw new Error(
      `Charge ${chargeRef} captured ${reported.chargeAmountCents} but its escrows hold ` +
        `${ledgerTotal}; the fee is not recorded`
    )
  }

  const shares = apportionFee(
    reported.feeCents,
    siblings.map((s) => s.grossAmountSourceCents)
  )
  const recordedAt = input.now ?? new Date()

  try {
    await prisma.$transaction(async (tx) => {
      for (const [i, s] of siblings.entries()) {
        // Conditional, so two concurrent recorders cannot both write; the
        // loser's whole transaction rolls back and it reads the winner's.
        const written = await tx.escrowTransaction.updateMany({
          where: { id: s.id, processorFeeCents: null },
          data: {
            processorFeeCents: shares[i],
            processorFeeCurrency: feeCurrency,
            processorFeeRef: reported.feeRef,
            processorFeeRecordedAt: recordedAt,
          },
        })
        if (written.count !== 1) throw new FeeAlreadyRecorded()
      }
    })
  } catch (err) {
    if (!(err instanceof FeeAlreadyRecorded)) throw err
  }

  const after = await prisma.escrowTransaction.findUnique({
    where: { id: escrow.id },
    select: { processorFeeCents: true, processorFeeCurrency: true },
  })
  if (after?.processorFeeCents == null || after.processorFeeCurrency == null) {
    // Another writer claimed a sibling but not this row: a partial record
    // that should be impossible. Loud, and nothing is paid on it.
    throw new Error(`Processor fee for escrow ${escrow.id} was only partly recorded`)
  }
  return {
    processorFeeCents: after.processorFeeCents,
    processorFeeCurrency: after.processorFeeCurrency,
  }
}

class FeeAlreadyRecorded extends Error {
  constructor() {
    super('processor fee already recorded by another writer')
  }
}

/**
 * The webhook's call: record the fee if the processor has it, and never fail
 * the webhook over it.
 *
 * A failure here is not lost -- release reads the fee again before paying and
 * refuses to pay without it -- so asking the processor to redeliver the whole
 * event would add nothing but noise. It is logged so a persistent failure
 * (an unsupported charge shape, a currency mismatch) is visible before a
 * counselor asks where their money is.
 */
export async function recordProcessorFeeQuietly(
  escrowId: string,
  gateway: PaymentGatewayAdapter
): Promise<void> {
  try {
    const recorded = await recordProcessorFee({ escrowId, gateway })
    if (!recorded) {
      console.info('[escrow] processor fee not settled yet; release will read it', escrowId)
    }
  } catch (err) {
    console.error('[escrow] processor fee could not be recorded', escrowId, err)
  }
}

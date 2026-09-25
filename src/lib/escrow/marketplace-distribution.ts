import { stripe } from '@/lib/stripe'
import Stripe from 'stripe'
import type { ProviderType } from '@prisma/client'
import { splitFee, settleProcessorFee, DEFAULT_PLATFORM_FEE_BPS } from '@/lib/escrow/money'
import { activePlatformFeeBps, CLIENT_WINDOW_HOURS } from '@/lib/escrow/ledger'
import { feeFromCharge } from '@/lib/escrow/stripe-gateway'

/**
 * Stripe Connect helpers: separate charges and transfers, called directly.
 *
 * ---------------------------------------------------------------------------
 * NOT WIRED. NOT THE PRODUCTION PATH. Do not call this for real money.
 * ---------------------------------------------------------------------------
 * The production escrow path is the ledger in `src/lib/escrow/ledger.ts`
 * (`createBooking`, `releaseEscrow`, `refundEscrow`), which moves money only
 * through the `PaymentGatewayAdapter` in `gateway.ts` / `stripe-gateway.ts`
 * and changes status only through `transitionEscrow`, the state machine in
 * `state.ts` and its audit trail. The functions below call Stripe directly and
 * write nothing to that ledger: a charge or transfer made here leaves no
 * EscrowTransaction row, no state transition and no audit record. Nothing in
 * the application imports this module (verified 2026-09-16). Before anything
 * does, route it through `transitionEscrow`, or use the ledger instead. The
 * ledger is authoritative wherever the two differ.
 *
 * What this module does keep consistent with the ledger, so that it cannot
 * contradict it if it is ever wired:
 *
 *  - The fee is the one counselors formally accept (`TAKE_RATE_TERMS` in
 *    `coach-marketplace.ts`): a 17% platform take (by default) PLUS the
 *    payment processor's actual transaction fee, both deducted from the
 *    counselor's payout. $100.00 with a $3.20 Stripe fee is $17.00 to the
 *    platform, $3.20 to Stripe and $79.80 to the counselor. Arithmetic is
 *    `money.ts` `splitFee` and `settleProcessorFee`: integer minor units,
 *    integer basis points, no floats anywhere.
 *  - The processor fee is never estimated. Release reads Stripe's actual fee
 *    from the charge's balance transaction and refuses to pay if Stripe has
 *    not settled it.
 *  - The take is resolved per counselor exactly as the ledger resolves it
 *    (`activePlatformFeeBps`) and fixed at booking. Release pays from the
 *    split recorded then; it never recomputes the take from today's
 *    constants, so a later rate change cannot rewrite what is owed.
 *  - If the processor fee exceeds the counselor's share, the payout is zero
 *    (never negative) and the platform bears the excess, as in the ledger.
 *  - The client window is the ledger's `CLIENT_WINDOW_HOURS`. There is one
 *    window on this platform, not two.
 *
 * A full refund here is safe only BEFORE release (the funds are still in the
 * platform balance). Stripe keeps its fee on a refunded charge; on a full
 * refund the counselor is paid nothing and bears none of it, so the platform
 * bears the whole fee, as in the ledger. Partial or post-dispute refunds
 * belong to the ledger's `refundEscrow`.
 */

/** The client window after delivery. Deliberately the ledger's, not a second value. */
export const COOLDOWN_WINDOW_HOURS = CLIENT_WINDOW_HOURS

/**
 * The split fixed at booking, before the processor fee is known. This is what
 * a caller records; release takes it back.
 */
export interface BookingSplit {
  grossAmountCents: number
  /** The rate this split was computed at, so it can be recorded beside it. */
  platformFeeBps: number
  platformTakeCents: number
  /**
   * The counselor's share BEFORE the processor fee. Not what is transferred:
   * the processor fee still comes out of this at release.
   */
  coachShareBeforeProcessorFeeCents: number
}

/** The full settlement once the processor's actual fee is known. */
export interface PayoutBreakdown {
  grossAmountCents: number
  platformFeeBps: number
  platformTakeCents: number
  /** What the processor actually charged on this payment. */
  processorFeeCents: number
  /** The part of the processor fee deducted from the counselor. */
  coachProcessorFeeCents: number
  /** The part the platform bore: non-zero only if the fee exceeded the counselor's share. */
  platformProcessorFeeCents: number
  /** Everything withheld from the counselor: the take plus their part of the fee. */
  totalCoachDeductionCents: number
  coachPayoutCents: number
}

/**
 * The booking-time split: the platform take, floored, and the counselor's
 * share before the processor fee (`splitFee`). The two sum to the gross.
 *
 * @param totalAmountCents integer minor units, non-negative
 * @param platformFeeBps integer basis points, 0..10000. A float rate such as
 *   0.17 is rejected rather than silently read as 0 bps.
 */
export function calculateBookingSplit(
  totalAmountCents: number,
  platformFeeBps: number = DEFAULT_PLATFORM_FEE_BPS
): BookingSplit {
  const { platformTakeCents, counselorPayoutCents } = splitFee(totalAmountCents, platformFeeBps)
  return {
    grossAmountCents: totalAmountCents,
    platformFeeBps,
    platformTakeCents,
    coachShareBeforeProcessorFeeCents: counselorPayoutCents,
  }
}

/**
 * The split counselors accepted: 17% platform take plus the processor's
 * actual fee, both deducted from the counselor.
 *
 * $100.00 at the default 1700 bps with a $3.20 processor fee is $17.00
 * platform, $3.20 processor, $79.80 counselor. The three always sum to the
 * gross exactly (when the fee exceeds the counselor's share, the counselor
 * gets zero and `platformProcessorFeeCents` carries the excess).
 *
 * @param processorFeeCents the processor's ACTUAL fee on this payment, in the
 *   same currency's minor units. Required: there is no default and no
 *   estimate.
 */
export function calculateMarketplaceFeeBreakdown(
  totalAmountCents: number,
  processorFeeCents: number,
  platformFeeBps: number = DEFAULT_PLATFORM_FEE_BPS
): PayoutBreakdown {
  const booking = calculateBookingSplit(totalAmountCents, platformFeeBps)
  return settleBookingSplit(booking, processorFeeCents)
}

function settleBookingSplit(booking: BookingSplit, processorFeeCents: number): PayoutBreakdown {
  const settled = settleProcessorFee({
    counselorRetainedCents: booking.coachShareBeforeProcessorFeeCents,
    processorFeeCents,
    refundBps: 0,
  })
  return {
    grossAmountCents: booking.grossAmountCents,
    platformFeeBps: booking.platformFeeBps,
    platformTakeCents: booking.platformTakeCents,
    processorFeeCents,
    coachProcessorFeeCents: settled.counselorProcessorFeeCents,
    platformProcessorFeeCents: settled.platformProcessorFeeCents,
    totalCoachDeductionCents: booking.platformTakeCents + settled.counselorProcessorFeeCents,
    coachPayoutCents: settled.counselorPayoutCents,
  }
}

/**
 * The booking split for a specific counselor, at the rate the ledger would
 * book them at: their negotiated override, else the active platform setting,
 * else the compiled-in default. Call this at BOOKING and store the result;
 * release takes that stored result and the processor's actual fee.
 */
export async function calculateBookingSplitForCounselor(
  counselorId: string,
  totalAmountCents: number
): Promise<BookingSplit> {
  const feeBps = await activePlatformFeeBps(counselorId)
  return calculateBookingSplit(totalAmountCents, feeBps)
}

/**
 * The split as recorded at booking. Release accepts only this, never a gross
 * to recompute the take from, so the take is what was agreed when the client
 * paid.
 */
export type RecordedSplit = BookingSplit

function assertRecordedSplit(split: RecordedSplit): void {
  const fields: (keyof RecordedSplit)[] = [
    'grossAmountCents',
    'platformFeeBps',
    'platformTakeCents',
    'coachShareBeforeProcessorFeeCents',
  ]
  for (const field of fields) {
    const value = split[field]
    if (!Number.isInteger(value) || value < 0) {
      throw new Error(`recordedSplit.${field} must be a non-negative integer, got ${value}`)
    }
  }
  // The only invariant a recorded split must satisfy on its own. It is not
  // re-derived from the rate: the record is the authority, and re-deriving it
  // is exactly the recomputation release must not do.
  if (
    split.platformTakeCents + split.coachShareBeforeProcessorFeeCents !==
    split.grossAmountCents
  ) {
    throw new Error(
      'recordedSplit.platformTakeCents + coachShareBeforeProcessorFeeCents must equal grossAmountCents'
    )
  }
}

/**
 * Stripe's actual fee on a PaymentIntent's charge, read from the charge's
 * balance transaction. Throws unless Stripe has settled it: a release must
 * never proceed on an unknown fee.
 */
export async function readSettledProcessorFee(paymentIntentId: string): Promise<{
  feeCents: number
  feeCurrency: string
  chargeAmountCents: number
  chargeCurrency: string
  feeRef: string
}> {
  const intent = await stripe.paymentIntents.retrieve(paymentIntentId, {
    expand: ['latest_charge.balance_transaction'],
  })
  if (intent.status !== 'succeeded') {
    throw new Error(`Processor fee unknown: PaymentIntent ${paymentIntentId} is ${intent.status}`)
  }
  const fee = feeFromCharge(intent.latest_charge)
  if (fee.status !== 'settled') {
    throw new Error(`Processor fee unknown for PaymentIntent ${paymentIntentId}: ${fee.reason}`)
  }
  return {
    feeCents: fee.feeCents,
    feeCurrency: fee.feeCurrency,
    chargeAmountCents: fee.chargeAmountCents,
    chargeCurrency: fee.chargeCurrency,
    feeRef: fee.feeRef,
  }
}

/**
 * Stripe currencies are three-letter ISO codes, sent lowercase. Required
 * rather than defaulted: the platform also settles through Flutterwave and
 * Paystack, and a silent 'usd' would mis-denominate every non-US booking.
 * (Those processors go through the gateway adapter, not this module.)
 */
function normaliseCurrency(currency: string): string {
  if (!/^[A-Za-z]{3}$/.test(currency)) {
    throw new Error(`currency must be a three-letter ISO 4217 code, got '${currency}'`)
  }
  return currency.toLowerCase()
}

/**
 * MCC 8099, "Medical Services and Health Practitioners, Not Elsewhere
 * Classified" -- the card-network category that covers mental health
 * counsellors. Right for a licensed clinical therapist.
 */
export const CLINICAL_THERAPIST_MCC = '8099'

/**
 * The merchant category code to declare for a provider, or undefined to let
 * Stripe set it.
 *
 * A pastoral coach is not a health practitioner, so 8099 would misdeclare
 * them to the card networks. No other code is clearly right for an individual
 * faith-based coach (8661 is for religious ORGANIZATIONS, not people paid for
 * a service), so this module does not guess: the caller may pass one it can
 * justify, and otherwise none is sent and Stripe-hosted onboarding sets the
 * MCC from the industry the coach declares (Stripe, "Set merchant category
 * codes"). The AI companion is never a payee.
 */
export function merchantCategoryFor(
  providerType: ProviderType,
  explicitMcc?: string
): string | undefined {
  if (explicitMcc !== undefined && !/^\d{4}$/.test(explicitMcc)) {
    throw new Error(`mcc must be four digits, got '${explicitMcc}'`)
  }
  switch (providerType) {
    case 'CLINICAL_THERAPIST':
      if (explicitMcc !== undefined && explicitMcc !== CLINICAL_THERAPIST_MCC) {
        throw new Error(`A clinical therapist is declared as MCC ${CLINICAL_THERAPIST_MCC}`)
      }
      return CLINICAL_THERAPIST_MCC
    case 'PASTORAL_COACH':
      if (explicitMcc === CLINICAL_THERAPIST_MCC) {
        throw new Error('A pastoral coach is not a health practitioner; MCC 8099 would misdeclare them')
      }
      return explicitMcc
    case 'AI_COMPANION':
      throw new Error('The AI companion is not a payee and has no connected account')
    default: {
      const unreachable: never = providerType
      throw new Error(`Unknown provider type ${String(unreachable)}`)
    }
  }
}

const PRODUCT_DESCRIPTION: Record<'CLINICAL_THERAPIST' | 'PASTORAL_COACH', string> = {
  CLINICAL_THERAPIST: 'Licensed marriage and family therapy services',
  // Says "non-clinical" so the account's own description cannot be read as a
  // claim to provide health care.
  PASTORAL_COACH: 'Christian marriage and family coaching (non-clinical)',
}

/**
 * Step 1: Creates an Express Connected Account and generates the onboarding link.
 */
export async function createCoachConnectedAccount(params: {
  email: string
  providerType: ProviderType
  /** Only honoured for a pastoral coach; see `merchantCategoryFor`. */
  mcc?: string
  countryCode?: string
  refreshUrl: string
  returnUrl: string
}): Promise<{ accountId: string; onboardingUrl: string }> {
  // Resolved before any Stripe call, so a bad provider type or MCC creates
  // nothing.
  const mcc = merchantCategoryFor(params.providerType, params.mcc)
  const productDescription =
    PRODUCT_DESCRIPTION[params.providerType as 'CLINICAL_THERAPIST' | 'PASTORAL_COACH']

  try {
    const account = await stripe.accounts.create({
      type: 'express',
      country: params.countryCode ?? 'US',
      email: params.email,
      capabilities: {
        card_payments: { requested: true },
        transfers: { requested: true },
      },
      business_profile: {
        product_description: productDescription,
        ...(mcc !== undefined ? { mcc } : {}),
      },
    })

    const accountLink = await stripe.accountLinks.create({
      account: account.id,
      refresh_url: params.refreshUrl,
      return_url: params.returnUrl,
      type: 'account_onboarding',
    })

    return {
      accountId: account.id,
      onboardingUrl: accountLink.url,
    }
  } catch (error) {
    const message = error instanceof Stripe.errors.StripeError ? error.message : String(error)
    throw new Error(`Failed to create and onboard coach account: ${message}`)
  }
}

export type EscrowChargeResult =
  | { outcome: 'succeeded'; paymentIntentId: string; transferGroup: string }
  | { outcome: 'processing'; paymentIntentId: string; transferGroup: string }
  | {
      /**
       * The card issuer wants the client to authenticate (3-D Secure). Not a
       * failure: hand `clientSecret` to Stripe.js `handleNextAction` in the
       * client's browser, then read the PaymentIntent again (or wait for its
       * webhook) before treating the booking as paid.
       */
      outcome: 'requires_action'
      paymentIntentId: string
      transferGroup: string
      clientSecret: string
      nextActionType: string
    }

/**
 * Step 2: Charges the client to the platform balance, held for the session.
 * Funds remain on the platform under `transfer_group = session_{sessionId}`.
 *
 * Confirmed server-side with `use_stripe_sdk`, so a card that needs 3-D Secure
 * comes back as `requires_action` for the client to complete in-browser
 * instead of failing outright. Redirect-only payment methods stay excluded
 * (`allow_redirects: 'never'`) because this flow has no return URL.
 */
export async function chargeClientToPlatformEscrow(params: {
  customerId: string
  paymentMethodId: string
  totalAmountCents: number
  currency: string
  sessionId: string
}): Promise<EscrowChargeResult> {
  if (!Number.isInteger(params.totalAmountCents) || params.totalAmountCents <= 0) {
    throw new Error(`totalAmountCents must be a positive integer, got ${params.totalAmountCents}`)
  }
  const currency = normaliseCurrency(params.currency)
  const transferGroup = `session_${params.sessionId}`

  let paymentIntent: Stripe.PaymentIntent
  try {
    paymentIntent = await stripe.paymentIntents.create(
      {
        amount: params.totalAmountCents,
        currency,
        customer: params.customerId,
        payment_method: params.paymentMethodId,
        confirm: true,
        use_stripe_sdk: true,
        automatic_payment_methods: { enabled: true, allow_redirects: 'never' },
        transfer_group: transferGroup,
        description: `Marketplace Counseling Escrow - Session ${params.sessionId}`,
        metadata: {
          sessionId: params.sessionId,
          type: 'counseling_escrow',
        },
      },
      // A retried request (network blip, double click) must not charge twice.
      { idempotencyKey: `marketplace-charge-${params.sessionId}` }
    )
  } catch (error) {
    if (error instanceof Stripe.errors.StripeCardError) {
      throw new Error(`Card declined: ${error.message}`)
    }
    const message = error instanceof Stripe.errors.StripeError ? error.message : String(error)
    throw new Error(`Stripe payment failed: ${message}`)
  }

  switch (paymentIntent.status) {
    case 'succeeded':
      return { outcome: 'succeeded', paymentIntentId: paymentIntent.id, transferGroup }
    case 'processing':
      return { outcome: 'processing', paymentIntentId: paymentIntent.id, transferGroup }
    case 'requires_action': {
      if (!paymentIntent.client_secret) {
        throw new Error(`PaymentIntent ${paymentIntent.id} requires action but has no client secret`)
      }
      return {
        outcome: 'requires_action',
        paymentIntentId: paymentIntent.id,
        transferGroup,
        clientSecret: paymentIntent.client_secret,
        nextActionType: paymentIntent.next_action?.type ?? 'unknown',
      }
    }
    default:
      // requires_payment_method after confirm is a decline that did not raise;
      // anything else is unexpected for a confirmed intent. Neither is paid.
      throw new Error(
        `Stripe payment not completed: PaymentIntent ${paymentIntent.id} is ${paymentIntent.status}`
      )
  }
}

/**
 * Step 3: When the client window closes after delivery.
 */
export function calculateCooldownExpiration(deliveredAt: Date = new Date()): Date {
  return new Date(deliveredAt.getTime() + COOLDOWN_WINDOW_HOURS * 3600_000)
}

/**
 * Step 4: When the client window closes with no complaint, pays the counselor
 * the recorded booking split less Stripe's actual fee on the charge.
 *
 * The take comes from `recordedSplit`, fixed at booking, and is never
 * recomputed. The fee is read from Stripe now (`readSettledProcessorFee`);
 * if Stripe has not settled it, nothing is transferred.
 */
export async function releaseEscrowToCoach(params: {
  coachStripeAccountId: string
  sessionId: string
  paymentIntentId: string
  currency: string
  recordedSplit: RecordedSplit
}): Promise<{ transferId: string; amountTransferredCents: number; breakdown: PayoutBreakdown }> {
  const split = params.recordedSplit
  assertRecordedSplit(split)
  const currency = normaliseCurrency(params.currency)

  const fee = await readSettledProcessorFee(params.paymentIntentId)
  // A fee in another currency cannot be subtracted from this payout, and a
  // charge of a different amount is not the one this split describes.
  if (fee.feeCurrency.toLowerCase() !== currency || fee.chargeCurrency.toLowerCase() !== currency) {
    throw new Error(
      `Charge ${params.paymentIntentId} is in ${fee.chargeCurrency} with its fee in ` +
        `${fee.feeCurrency}; this payout is in ${currency}`
    )
  }
  if (fee.chargeAmountCents !== split.grossAmountCents) {
    throw new Error(
      `Charge ${params.paymentIntentId} captured ${fee.chargeAmountCents}, not the recorded ` +
        `${split.grossAmountCents}`
    )
  }

  const breakdown = settleBookingSplit(split, fee.feeCents)
  if (breakdown.coachPayoutCents <= 0) {
    throw new Error(`Coach payout is 0 for session ${params.sessionId}; nothing to transfer`)
  }

  try {
    const transfer = await stripe.transfers.create(
      {
        amount: breakdown.coachPayoutCents,
        currency,
        destination: params.coachStripeAccountId,
        transfer_group: `session_${params.sessionId}`,
        description: `Payout for session ${params.sessionId} (platform fee ${split.platformFeeBps} bps plus processor fee)`,
        metadata: {
          sessionId: params.sessionId,
          grossAmountCents: String(split.grossAmountCents),
          platformFeeBps: String(split.platformFeeBps),
          platformTakeCents: String(split.platformTakeCents),
          processorFeeCents: String(breakdown.processorFeeCents),
          coachProcessorFeeCents: String(breakdown.coachProcessorFeeCents),
          processorFeeRef: fee.feeRef,
        },
      },
      { idempotencyKey: `marketplace-release-${params.sessionId}` }
    )

    return {
      transferId: transfer.id,
      amountTransferredCents: breakdown.coachPayoutCents,
      breakdown,
    }
  } catch (error) {
    const message = error instanceof Stripe.errors.StripeError ? error.message : String(error)
    throw new Error(`Transfer to coach failed: ${message}`)
  }
}

/**
 * Step 5: Handles a client complaint during the client window.
 * Refunds the client in full from the platform balance. Safe only before
 * release: nothing has reached the counselor, so there is nothing to claw back.
 * Stripe keeps its fee on the refunded charge; the counselor, who is paid
 * nothing, bears none of it, so it is the platform's cost.
 */
export async function refundComplainedEscrow(params: {
  paymentIntentId: string
  sessionId: string
  reason?: 'requested_by_customer' | 'fraudulent'
}): Promise<{ refundId: string; status: string }> {
  try {
    const refund = await stripe.refunds.create(
      {
        payment_intent: params.paymentIntentId,
        reason: params.reason ?? 'requested_by_customer',
        metadata: {
          sessionId: params.sessionId,
          action: 'cooldown_complaint_refund',
        },
      },
      { idempotencyKey: `marketplace-refund-${params.sessionId}` }
    )

    return {
      refundId: refund.id,
      // A refund can be pending or fail after creation; reporting 'succeeded'
      // for a missing status would claim money moved that may not have.
      status: refund.status ?? 'unknown',
    }
  } catch (error) {
    const message = error instanceof Stripe.errors.StripeError ? error.message : String(error)
    throw new Error(`Escrow refund failed: ${message}`)
  }
}

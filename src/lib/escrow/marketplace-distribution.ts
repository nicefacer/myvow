import { stripe } from '@/lib/stripe'
import Stripe from 'stripe'
import type { ProviderType } from '@prisma/client'
import { splitFee, DEFAULT_PLATFORM_FEE_BPS } from '@/lib/escrow/money'
import { activePlatformFeeBps, CLIENT_WINDOW_HOURS } from '@/lib/escrow/ledger'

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
 * does, route it through `transitionEscrow`, or use the ledger instead.
 *
 * What this module does keep consistent with the ledger, so that it cannot
 * contradict it if it is ever wired:
 *
 *  - The fee is the one counselors formally accept (`TAKE_RATE_TERMS` in
 *    `coach-marketplace.ts`): a flat platform take-rate, 17% by default,
 *    INCLUSIVE of merchant processing. The card fee is paid out of the
 *    platform's share; it is never deducted a second time from the counselor.
 *    Arithmetic is `money.ts` `splitFee`: integer minor units, integer basis
 *    points, no floats anywhere.
 *  - The rate is resolved per counselor exactly as the ledger resolves it
 *    (`activePlatformFeeBps`), and the split is fixed at booking. Release pays
 *    the split recorded then; it never recomputes from today's constants, so a
 *    later rate change cannot rewrite what a booked counselor is owed.
 *  - The client window is the ledger's `CLIENT_WINDOW_HOURS`. There is one
 *    window on this platform, not two.
 *
 * A full refund here is safe only BEFORE release (the funds are still in the
 * platform balance). Partial or post-dispute refunds belong to the ledger's
 * `refundEscrow`, which splits the giveback with `splitRefund`.
 */

/** The client window after delivery. Deliberately the ledger's, not a second value. */
export const COOLDOWN_WINDOW_HOURS = CLIENT_WINDOW_HOURS

export interface PayoutBreakdown {
  grossAmountCents: number
  /** The rate this split was computed at, so it can be recorded beside it. */
  platformFeeBps: number
  /**
   * The platform's whole share. Merchant processing fees are paid OUT of this
   * amount -- the accepted term is "merchant fees included" -- so the
   * platform's net after Stripe is less than this, and that is the platform's
   * cost, not the counselor's.
   */
  platformTakeCents: number
  /**
   * Everything withheld from the counselor. Equal to `platformTakeCents` by the
   * accepted term; kept as its own field so a caller reading "what did the
   * counselor lose" cannot mistake a missing card-fee line for an oversight.
   */
  totalPlatformDeductionCents: number
  coachPayoutCents: number
}

/**
 * The split counselors accepted: a flat take-rate, merchant fees included.
 *
 * $100.00 at the default 1700 bps is $17.00 to the platform and $83.00 to the
 * counselor. The platform share is floored and the counselor takes the
 * remainder (`splitFee`), so the two always sum to the gross exactly.
 *
 * @param totalAmountCents integer minor units, non-negative
 * @param platformFeeBps integer basis points, 0..10000. A float rate such as
 *   0.17 is rejected rather than silently read as 0 bps.
 */
export function calculateMarketplaceFeeBreakdown(
  totalAmountCents: number,
  platformFeeBps: number = DEFAULT_PLATFORM_FEE_BPS
): PayoutBreakdown {
  const { platformTakeCents, counselorPayoutCents } = splitFee(totalAmountCents, platformFeeBps)
  return {
    grossAmountCents: totalAmountCents,
    platformFeeBps,
    platformTakeCents,
    totalPlatformDeductionCents: platformTakeCents,
    coachPayoutCents: counselorPayoutCents,
  }
}

/**
 * The split for a specific counselor, at the rate the ledger would book them
 * at: their negotiated override, else the active platform setting, else the
 * compiled-in default. Call this at BOOKING and store the result; release
 * takes that stored result.
 */
export async function calculateMarketplaceFeeBreakdownForCounselor(
  counselorId: string,
  totalAmountCents: number
): Promise<PayoutBreakdown> {
  const feeBps = await activePlatformFeeBps(counselorId)
  return calculateMarketplaceFeeBreakdown(totalAmountCents, feeBps)
}

/**
 * The split as recorded at booking. Release accepts only this, never a gross
 * to recompute from, so the payout is what was agreed when the client paid.
 */
export type RecordedSplit = Pick<
  PayoutBreakdown,
  'grossAmountCents' | 'platformFeeBps' | 'platformTakeCents' | 'coachPayoutCents'
>

function assertRecordedSplit(split: RecordedSplit): void {
  const fields: (keyof RecordedSplit)[] = [
    'grossAmountCents',
    'platformFeeBps',
    'platformTakeCents',
    'coachPayoutCents',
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
  if (split.platformTakeCents + split.coachPayoutCents !== split.grossAmountCents) {
    throw new Error('recordedSplit.platformTakeCents + coachPayoutCents must equal grossAmountCents')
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
 * Step 4: Transfers the counselor's share once the client window has closed
 * with no complaint.
 *
 * Pays `recordedSplit.coachPayoutCents` -- the amount fixed at booking --
 * and never recomputes it. If the platform rate has changed since booking,
 * the counselor is still paid what they were booked at.
 */
export async function releaseEscrowToCoach(params: {
  coachStripeAccountId: string
  sessionId: string
  currency: string
  recordedSplit: RecordedSplit
}): Promise<{ transferId: string; amountTransferredCents: number }> {
  const split = params.recordedSplit
  assertRecordedSplit(split)
  const currency = normaliseCurrency(params.currency)

  if (split.coachPayoutCents <= 0) {
    throw new Error(`Recorded coach payout is 0 for session ${params.sessionId}`)
  }

  try {
    const transfer = await stripe.transfers.create(
      {
        amount: split.coachPayoutCents,
        currency,
        destination: params.coachStripeAccountId,
        transfer_group: `session_${params.sessionId}`,
        description: `Payout for session ${params.sessionId} (platform fee ${split.platformFeeBps} bps, merchant fees included)`,
        metadata: {
          sessionId: params.sessionId,
          grossAmountCents: String(split.grossAmountCents),
          platformFeeBps: String(split.platformFeeBps),
          platformTakeCents: String(split.platformTakeCents),
        },
      },
      { idempotencyKey: `marketplace-release-${params.sessionId}` }
    )

    return {
      transferId: transfer.id,
      amountTransferredCents: split.coachPayoutCents,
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

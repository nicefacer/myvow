/**
 * The boundary between escrow logic and a payment processor.
 *
 * Everything Stripe-shaped lives behind this interface so the ledger, the
 * state machine and the money arithmetic are all testable with no credentials
 * and no network. It is also where a Flutterwave or Paystack adapter will slot
 * in for the Africa rollout without the ledger changing.
 *
 * No Flutterwave or Paystack escrow adapter exists yet. When one is written it
 * must implement `settledProcessorFee` from that processor's own settlement
 * data, or return `unsupported` -- in which case its escrows cannot release,
 * by design, rather than paying a counselor on a guessed fee.
 */

import type { PaymentGateway } from '@prisma/client'
import type { PaymentKind } from '@/lib/escrow/payment-kinds'

export interface CheckoutRequest {
  escrowId: string
  amountCents: number
  currency: string
  clientEmail: string
  successUrl: string
  cancelUrl: string
  /**
   * What this payment is. Decides the webhook branch, the display label and
   * the card-statement suffix, all from one registry entry.
   *
   * There is deliberately no productName: a free-text field here is how a
   * counselor's service title reached Stripe's receipts and retained records.
   */
  kind: PaymentKind
}

/**
 * What a gateway reports about its own fee on a settled charge.
 *
 * `unsupported` is a real answer, not an error to paper over: an adapter
 * that cannot read the fee it actually charged must say so, and release then
 * refuses to pay (the counselor's payout is net of that fee, and a guessed
 * fee is a guessed payout).
 */
export type SettledProcessorFee =
  | {
      status: 'settled'
      /** The whole charge's fee, integer minor units of `feeCurrency`. */
      feeCents: number
      /** ISO 4217, as the gateway reports it. */
      feeCurrency: string
      /** The charge the fee was taken on, so the ledger can check it is ours. */
      chargeAmountCents: number
      chargeCurrency: string
      /** The gateway's record of the fee (Stripe: a balance transaction id). */
      feeRef: string
    }
  /** Not settled yet (or not paid at all). Ask again later. */
  | { status: 'pending'; reason: string }
  /** This gateway, or this kind of reference, cannot report its fee. */
  | { status: 'unsupported'; reason: string }

export interface PaymentGatewayAdapter {
  /**
   * Which processor this adapter speaks for. The ledger refuses to move an
   * escrow's money through an adapter that did not take the charge.
   */
  readonly gatewayId: PaymentGateway

  /** Hosted checkout. Card data never reaches MyVow. */
  createCheckout(req: CheckoutRequest): Promise<{ checkoutUrl: string; paymentRef: string }>

  /** Moves the counselor's share out of the platform balance on release. */
  transferToCounselor(req: {
    connectAccountId: string
    amountCents: number
    currency: string
    escrowId: string
  }): Promise<{ transferRef: string }>

  refundToClient(req: {
    paymentRef: string
    amountCents: number
    escrowId: string
  }): Promise<{ refundRef: string }>

  /** Stripe-hosted Express onboarding; MyVow never sees banking details. */
  createOnboardingLink(req: {
    connectAccountId: string
    returnUrl: string
    refreshUrl: string
  }): Promise<{ url: string }>

  isPayoutReady(connectAccountId: string): Promise<boolean>

  /**
   * The fee the processor actually charged on a settled charge, read from the
   * processor itself. `paymentRef` is the reference the ledger stored for the
   * charge (the real one, never a package child's synthetic `#n` reference).
   */
  settledProcessorFee(paymentRef: string): Promise<SettledProcessorFee>

  /** Hosted subscription checkout for a monthly retainer. */
  createSubscriptionCheckout(req: {
    subscriptionRecordId: string
    /** The recurring amount, charged once per interval. */
    monthlyAmountCents: number
    currency: string
    kind: PaymentKind
    clientEmail: string
    successUrl: string
    cancelUrl: string
    /**
     * Billing interval. Defaults to monthly, which retainers rely on --
     * without this an annual subscription would bill twelve times over.
     */
    interval?: 'month' | 'year'
  }): Promise<{ checkoutUrl: string }>

  /** Stops future billing. Never cancels retroactively. */
  cancelSubscriptionAtPeriodEnd(stripeSubscriptionId: string): Promise<{ cancelAt: Date | null }>
}

/**
 * In-memory adapter for tests. Records what it was asked to do so a test can
 * assert on it, and can be told to fail so the "transfer failed" path -- where
 * the escrow must stay HELD rather than being marked released -- is
 * exercisable without a Stripe account.
 */
export class FakeGateway implements PaymentGatewayAdapter {
  readonly gatewayId = 'STRIPE_CONNECT' as const
  checkouts: CheckoutRequest[] = []
  transfers: { connectAccountId: string; amountCents: number; escrowId: string }[] = []
  refunds: { paymentRef: string; amountCents: number; escrowId: string }[] = []
  subscriptionCancels: string[] = []
  failTransfers = false
  payoutsReady = true
  /** What settledProcessorFee answers; tests set it per case. */
  processorFee: SettledProcessorFee = { status: 'pending', reason: 'fake: not set' }
  feeLookups: string[] = []

  async createCheckout(req: CheckoutRequest) {
    this.checkouts.push(req)
    return {
      checkoutUrl: `https://fake.test/checkout/${req.escrowId}`,
      paymentRef: `pi_fake_${req.escrowId}`,
    }
  }

  async transferToCounselor(req: {
    connectAccountId: string
    amountCents: number
    currency: string
    escrowId: string
  }) {
    if (this.failTransfers) throw new Error('transfer failed')
    this.transfers.push({
      connectAccountId: req.connectAccountId,
      amountCents: req.amountCents,
      escrowId: req.escrowId,
    })
    return { transferRef: `tr_fake_${this.transfers.length}` }
  }

  async refundToClient(req: { paymentRef: string; amountCents: number; escrowId: string }) {
    this.refunds.push(req)
    return { refundRef: `re_fake_${this.refunds.length}` }
  }

  async createOnboardingLink() {
    return { url: 'https://fake.test/onboarding' }
  }

  async isPayoutReady() {
    return this.payoutsReady
  }

  async settledProcessorFee(paymentRef: string) {
    this.feeLookups.push(paymentRef)
    return this.processorFee
  }

  async createSubscriptionCheckout(req: { subscriptionRecordId: string }) {
    return { checkoutUrl: `https://fake.test/subscribe/${req.subscriptionRecordId}` }
  }

  async cancelSubscriptionAtPeriodEnd(stripeSubscriptionId: string) {
    this.subscriptionCancels.push(stripeSubscriptionId)
    return { cancelAt: new Date('2026-10-01T00:00:00Z') }
  }
}

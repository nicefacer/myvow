/**
 * The boundary between escrow logic and a payment processor.
 *
 * Everything Stripe-shaped lives behind this interface so the ledger, the
 * state machine and the money arithmetic are all testable with no credentials
 * and no network. It is also where a Flutterwave or Paystack adapter will slot
 * in for the Africa rollout without the ledger changing.
 */

export interface CheckoutRequest {
  escrowId: string
  amountCents: number
  currency: string
  productName: string
  clientEmail: string
  successUrl: string
  cancelUrl: string
  /** Which webhook branch handles this. Defaults to a single-session booking. */
  kind?: 'counseling_escrow' | 'counseling_package'
}

export interface PaymentGatewayAdapter {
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

  /** Hosted subscription checkout for a monthly retainer. */
  createSubscriptionCheckout(req: {
    subscriptionRecordId: string
    /** The recurring amount, charged once per interval. */
    monthlyAmountCents: number
    currency: string
    productName: string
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
  transfers: { connectAccountId: string; amountCents: number; escrowId: string }[] = []
  refunds: { paymentRef: string; amountCents: number; escrowId: string }[] = []
  subscriptionCancels: string[] = []
  failTransfers = false

  async createCheckout(req: CheckoutRequest) {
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
    return true
  }

  async createSubscriptionCheckout(req: { subscriptionRecordId: string }) {
    return { checkoutUrl: `https://fake.test/subscribe/${req.subscriptionRecordId}` }
  }

  async cancelSubscriptionAtPeriodEnd(stripeSubscriptionId: string) {
    this.subscriptionCancels.push(stripeSubscriptionId)
    return { cancelAt: new Date('2026-10-01T00:00:00Z') }
  }
}

import { stripe } from '@/lib/stripe'
import type { PaymentGatewayAdapter, CheckoutRequest } from '@/lib/escrow/gateway'
import { specFor } from '@/lib/escrow/payment-kinds'

/**
 * Stripe Connect, separate charges and transfers.
 *
 * The client is charged to the PLATFORM account, so funds land in the
 * platform's Stripe balance and stay there while the escrow is HELD. On
 * release a Transfer moves the counselor's share to their connected account.
 *
 * This is the pattern that keeps MyVow out of money transmission: Stripe holds
 * the funds throughout and remains the licensed party. Destination charges
 * would split at payment time and leave nothing to hold; manual capture would
 * expire in about seven days, well before a booking made three weeks out.
 *
 * NOT YET VERIFIED against a live Stripe account -- this repo has no Stripe
 * credentials. Everything on the other side of the adapter interface is
 * tested; these calls are not. Before launch, run a full test-mode booking,
 * both-party completion, and a transfer landing in a test connected account.
 */
export const stripeGateway: PaymentGatewayAdapter = {
  async createCheckout(req: CheckoutRequest) {
    const spec = specFor(req.kind)
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      customer_email: req.clientEmail,
      line_items: [
        {
          price_data: {
            currency: req.currency.toLowerCase(),
            product_data: { name: spec.label },
            unit_amount: req.amountCents,
          },
          quantity: 1,
        },
      ],
      payment_intent_data: {
        // Composed with the account's prefix to form the card statement.
        statement_descriptor_suffix: spec.statementSuffix,
        // What the Stripe receipt email says. Neutral by construction.
        description: spec.label,
      },
      // Read back by the webhook to find the escrow row, or the package
      // purchase whose session escrows it should materialise.
      metadata:
        req.kind === 'counseling_package'
          ? { type: spec.metadataType, purchaseId: req.escrowId }
          : { type: spec.metadataType, escrowId: req.escrowId },
      success_url: req.successUrl,
      cancel_url: req.cancelUrl,
    })

    if (!session.url) throw new Error('Stripe returned a checkout session with no URL')
    return { checkoutUrl: session.url, paymentRef: session.id }
  },

  async transferToCounselor(req) {
    const transfer = await stripe.transfers.create(
      {
        amount: req.amountCents,
        currency: req.currency.toLowerCase(),
        destination: req.connectAccountId,
        transfer_group: req.escrowId,
      },
      // Stripe deduplicates on this key, so a retried release cannot pay twice.
      { idempotencyKey: `escrow-release-${req.escrowId}` }
    )
    return { transferRef: transfer.id }
  },

  async refundToClient(req) {
    const session = await stripe.checkout.sessions.retrieve(req.paymentRef)
    const paymentIntent = session.payment_intent
    if (typeof paymentIntent !== 'string') {
      throw new Error(`No payment intent on session ${req.paymentRef}`)
    }
    const refund = await stripe.refunds.create(
      { payment_intent: paymentIntent, amount: req.amountCents },
      { idempotencyKey: `escrow-refund-${req.escrowId}-${req.amountCents}` }
    )
    return { refundRef: refund.id }
  },

  async createOnboardingLink(req) {
    const link = await stripe.accountLinks.create({
      account: req.connectAccountId,
      return_url: req.returnUrl,
      refresh_url: req.refreshUrl,
      type: 'account_onboarding',
    })
    return { url: link.url }
  },

  async isPayoutReady(connectAccountId: string) {
    const account = await stripe.accounts.retrieve(connectAccountId)
    return account.charges_enabled === true && account.payouts_enabled === true
  },

  async createSubscriptionCheckout(req) {
    const spec = specFor(req.kind)
    // Subscription-mode sessions do not accept payment_intent_data, so the
    // card descriptor derives from the price and the account rather than from
    // a suffix set here. The neutral product name is what carries for these --
    // a different mechanism to the payment-mode path above, and worth knowing
    // when changing either.
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      customer_email: req.clientEmail,
      line_items: [
        {
          price_data: {
            currency: req.currency.toLowerCase(),
            product_data: { name: spec.label },
            unit_amount: req.monthlyAmountCents,
            recurring: { interval: req.interval ?? 'month' },
          },
          quantity: 1,
        },
      ],
      metadata: { type: spec.metadataType, subscriptionRecordId: req.subscriptionRecordId },
      subscription_data: {
        metadata: { type: spec.metadataType, subscriptionRecordId: req.subscriptionRecordId },
      },
      success_url: req.successUrl,
      cancel_url: req.cancelUrl,
    })
    if (!session.url) throw new Error('Stripe returned a subscription session with no URL')
    return { checkoutUrl: session.url }
  },

  async cancelSubscriptionAtPeriodEnd(stripeSubscriptionId: string) {
    // cancel_at_period_end, never an immediate cancel: the client has paid for
    // the current period and keeps it.
    const updated = await stripe.subscriptions.update(stripeSubscriptionId, {
      cancel_at_period_end: true,
    })
    return { cancelAt: updated.cancel_at ? new Date(updated.cancel_at * 1000) : null }
  },
}

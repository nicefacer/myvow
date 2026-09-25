import type Stripe from 'stripe'
import { stripe } from '@/lib/stripe'
import type {
  PaymentGatewayAdapter,
  CheckoutRequest,
  SettledProcessorFee,
} from '@/lib/escrow/gateway'
import { specFor, type PaymentKind } from '@/lib/escrow/payment-kinds'

/**
 * The metadata a one-time checkout must carry so the webhook can find what the
 * payment was for. Each kind names a different id field -- the webhook reads
 * `purchaseId` for a package, `escrowId` for a single session -- so a wrong
 * mapping here silently mis-tags a live charge.
 *
 * `createCheckout` serves one-time counseling payments only. Any other kind is
 * a caller error, and failing loudly here is far better than emitting a charge
 * Stripe records under the wrong shape. When course or shop one-time checkout
 * is built, add its case; do not let it fall through.
 */
export function checkoutMetadata(kind: PaymentKind, id: string): Record<string, string> {
  const type = specFor(kind).metadataType
  switch (kind) {
    case 'counseling_session':
      return { type, escrowId: id }
    case 'counseling_package':
      return { type, purchaseId: id }
    default:
      throw new Error(
        `createCheckout does not serve payment kind '${kind}'; it is for one-time counseling checkouts only`
      )
  }
}

/**
 * Fee types that are the processor's own charge for taking the payment.
 *
 * `tax` is tax Stripe levies on its fee (VAT/GST in some countries), and
 * `payment_method_passthrough_fee` is a network or method fee Stripe passes
 * through; both are part of what processing this payment cost. An
 * `application_fee` is a PLATFORM fee on a connected-account charge, which
 * this integration never creates, so seeing one means the charge is not
 * shaped as this code assumes. That, and any type Stripe adds later, is
 * refused rather than folded into a counselor's deduction.
 */
const PROCESSOR_FEE_TYPES = new Set(['stripe_fee', 'tax', 'payment_method_passthrough_fee'])

/**
 * Reads the processor fee off a charge whose balance transaction is expanded.
 *
 * Pure, so the exact reading of Stripe's object is tested without a network.
 * `balance_transaction.fee` is the total Stripe took on this charge, in the
 * balance transaction's currency -- the platform's settlement currency, which
 * can differ from the charge currency. The ledger refuses that case rather
 * than subtracting one currency from another.
 */
export function feeFromCharge(
  charge: Stripe.Charge | string | null | undefined
): SettledProcessorFee {
  if (!charge || typeof charge === 'string') {
    return { status: 'pending', reason: 'no expanded charge yet' }
  }
  if (charge.status !== 'succeeded' || charge.paid !== true) {
    return { status: 'pending', reason: `charge ${charge.id} is ${charge.status}` }
  }
  const bt = charge.balance_transaction
  if (!bt) {
    return { status: 'pending', reason: `charge ${charge.id} has no balance transaction yet` }
  }
  if (typeof bt === 'string') {
    // Only reachable if a caller forgot the expand. Refusing is safer than a
    // second, unexpanded read path.
    return { status: 'unsupported', reason: `balance transaction ${bt} was not expanded` }
  }

  if (!Number.isInteger(bt.fee) || bt.fee < 0) {
    return { status: 'unsupported', reason: `balance transaction ${bt.id} has fee ${bt.fee}` }
  }
  const details = bt.fee_details ?? []
  const foreign = details.find((d) => !PROCESSOR_FEE_TYPES.has(d.type))
  if (foreign) {
    return {
      status: 'unsupported',
      reason: `balance transaction ${bt.id} carries a '${foreign.type}' fee, which is not a processor fee`,
    }
  }
  const itemised = details.reduce((sum, d) => sum + d.amount, 0)
  if (details.length > 0 && itemised !== bt.fee) {
    return {
      status: 'unsupported',
      reason: `balance transaction ${bt.id} fee ${bt.fee} does not equal its itemised total ${itemised}`,
    }
  }

  return {
    status: 'settled',
    feeCents: bt.fee,
    feeCurrency: bt.currency,
    // amount_captured, not amount: the fee is on what was actually taken.
    chargeAmountCents: charge.amount_captured,
    chargeCurrency: charge.currency,
    feeRef: bt.id,
  }
}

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
  gatewayId: 'STRIPE_CONNECT',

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
      metadata: checkoutMetadata(req.kind, req.escrowId),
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
    const idempotencyKey = `escrow-refund-${req.escrowId}-${req.amountCents}`

    // A retainer period's reference is the Stripe invoice, not a checkout
    // session. Retrieving it as a session fails, so the refund goes against
    // the invoice's charge instead.
    if (req.paymentRef.startsWith('in_')) {
      const invoice = await stripe.invoices.retrieve(req.paymentRef)
      const charge = typeof invoice.charge === 'string' ? invoice.charge : invoice.charge?.id
      if (!charge) throw new Error(`No charge on invoice ${req.paymentRef}`)
      const refund = await stripe.refunds.create(
        { charge, amount: req.amountCents },
        { idempotencyKey }
      )
      return { refundRef: refund.id }
    }

    const session = await stripe.checkout.sessions.retrieve(req.paymentRef)
    const paymentIntent = session.payment_intent
    if (typeof paymentIntent !== 'string') {
      throw new Error(`No payment intent on session ${req.paymentRef}`)
    }
    const refund = await stripe.refunds.create(
      { payment_intent: paymentIntent, amount: req.amountCents },
      { idempotencyKey }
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

  async settledProcessorFee(paymentRef: string) {
    // One-time checkouts (a single session or a package) are stored by
    // checkout session id.
    if (paymentRef.startsWith('cs_')) {
      const session = await stripe.checkout.sessions.retrieve(paymentRef, {
        expand: ['payment_intent.latest_charge.balance_transaction'],
      })
      // A completed session is not necessarily a paid one: delayed payment
      // methods complete first and settle later.
      if (session.payment_status !== 'paid') {
        return { status: 'pending', reason: `session ${paymentRef} is ${session.payment_status}` }
      }
      const intent = session.payment_intent
      if (!intent || typeof intent === 'string') {
        return { status: 'pending', reason: `session ${paymentRef} has no expanded payment intent` }
      }
      if (intent.status !== 'succeeded') {
        return { status: 'pending', reason: `payment intent ${intent.id} is ${intent.status}` }
      }
      return feeFromCharge(intent.latest_charge)
    }

    // Retainer periods are stored by invoice id.
    if (paymentRef.startsWith('in_')) {
      const invoice = await stripe.invoices.retrieve(paymentRef, {
        expand: ['charge.balance_transaction'],
      })
      if (invoice.status !== 'paid') {
        return { status: 'pending', reason: `invoice ${paymentRef} is ${invoice.status}` }
      }
      if (!invoice.charge) {
        // Paid from customer credit, or otherwise without a card charge.
        // There is no processor fee to read, and assuming zero is a guess.
        return {
          status: 'unsupported',
          reason: `invoice ${paymentRef} was paid without a charge; its fee cannot be read`,
        }
      }
      return feeFromCharge(invoice.charge)
    }

    return {
      status: 'unsupported',
      reason: `'${paymentRef}' is not a Stripe checkout session or invoice reference`,
    }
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

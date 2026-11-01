import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import Stripe from 'stripe'
import { transitionEscrow } from '@/lib/escrow/ledger'
import { syncConnectAccountState } from '@/lib/escrow/connect-sync'
import { recordProcessorFeeQuietly } from '@/lib/escrow/processor-fee'
import { stripeGateway } from '@/lib/escrow/stripe-gateway'
import { openRetainerPeriod } from '@/lib/pricing/retainer-ledger'
import { dispatchCheckoutCompleted } from '@/lib/stripe-checkout'
import { markSaleExpired, markSalePaid } from '@/lib/course-builder/sales'
import { specFor } from '@/lib/escrow/payment-kinds'
import {
  markAiSubscriptionPastDue,
  downgradeAiSubscriptionToFree,
} from '@/lib/ai-subscription'
import {
  markChurchSubscriptionPastDue,
  restoreChurchSubscription,
  endChurchSubscription,
  syncChurchSubscriptionPlan,
} from '@/lib/church/subscription'

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, { apiVersion: '2023-10-16' })
const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET!

export async function POST(request: NextRequest) {
  const body = await request.text()
  const sig = request.headers.get('stripe-signature')!

  let event: Stripe.Event
  try {
    event = stripe.webhooks.constructEvent(body, sig, webhookSecret)
  } catch (err: any) {
    console.error('Webhook signature verification failed:', err.message)
    return NextResponse.json({ error: 'Invalid signature' }, { status: 400 })
  }

  switch (event.type) {
    case 'checkout.session.completed': {
      await dispatchCheckoutCompleted(event.data.object as Stripe.Checkout.Session)
      break
    }

    // Slice 11 coach courses: a delayed payment method (e.g. bank debit)
    // completes checkout unpaid and settles here; an abandoned checkout
    // expires. Scoped to coach_course so other kinds keep their behaviour.
    case 'checkout.session.async_payment_succeeded': {
      const session = event.data.object as Stripe.Checkout.Session
      if (session.metadata?.type === specFor('coach_course').metadataType) await markSalePaid(session)
      break
    }

    case 'checkout.session.expired': {
      const session = event.data.object as Stripe.Checkout.Session
      if (session.metadata?.type === specFor('coach_course').metadataType) await markSaleExpired(session)
      break
    }

    case 'invoice.payment_succeeded': {
      const invoice = event.data.object as Stripe.Invoice
      const subscriptionId =
        typeof invoice.subscription === 'string' ? invoice.subscription : invoice.subscription?.id
      const line = invoice.lines?.data?.[0]

      // A church renewal that clears after a failure lifts PAST_DUE back to
      // ACTIVE. No-op for every other subscription and for ordinary renewals.
      if (subscriptionId) await restoreChurchSubscription(subscriptionId)

      if (subscriptionId && line?.period?.start && line?.period?.end) {
        // Idempotent: openRetainerPeriod returns null without writing when a
        // period escrow already exists, so a redelivered invoice cannot hold
        // the same month's money twice.
        await openRetainerPeriod({
          stripeSubscriptionId: subscriptionId,
          periodStart: new Date(line.period.start * 1000),
          periodEnd: new Date(line.period.end * 1000),
          amountCents: invoice.amount_paid,
          invoiceRef: invoice.id,
        })
        // Looked up by the invoice rather than taken from the call above, so a
        // redelivered invoice (which opens nothing) still gets its fee
        // recorded if the first delivery could not. The counselor's payout is
        // net of this fee; release reads it again if this fails.
        const periodEscrow = await prisma.escrowTransaction.findUnique({
          where: { gatewayPaymentRef: invoice.id },
          select: { id: true },
        })
        if (periodEscrow) await recordProcessorFeeQuietly(periodEscrow.id, stripeGateway)
      }
      break
    }

    case 'invoice.payment_failed': {
      const invoice = event.data.object as Stripe.Invoice
      const subscriptionId =
        typeof invoice.subscription === 'string' ? invoice.subscription : invoice.subscription?.id
      if (subscriptionId) {
        // No escrow is opened for an unpaid period, so nothing is ever held
        // that was not collected.
        await prisma.retainerSubscription.updateMany({
          where: { stripeSubscriptionId: subscriptionId },
          data: { status: 'PAST_DUE' },
        })
        // An AI subscription that failed to renew: flag PAST_DUE, keep the tier
        // as a short grace. updateMany no-ops for a non-AI subscription id.
        await markAiSubscriptionPastDue(subscriptionId)
        // Same for a church plan: PAST_DUE, plan and seats kept as grace.
        await markChurchSubscriptionPastDue(subscriptionId)
      }
      break
    }

    case 'customer.subscription.updated': {
      const subscription = event.data.object as Stripe.Subscription
      // A church that switched plan in the Stripe billing portal moves to the
      // plan its subscription now bills for. No-op for any other subscription.
      await syncChurchSubscriptionPlan(subscription.id, subscription.items?.data?.[0]?.price?.id)
      break
    }

    case 'customer.subscription.deleted': {
      const subscription = event.data.object as Stripe.Subscription
      // The period-end downgrade for a cancelled AI subscription. No-ops for
      // any subscription that is not an AI one; logged so an unexpected
      // volume of these is still visible.
      await downgradeAiSubscriptionToFree(subscription.id)
      // A church plan that ended. No-ops for any non-church subscription.
      await endChurchSubscription(subscription.id)
      console.debug('[webhook] subscription.deleted processed', subscription.id)
      break
    }

    case 'charge.dispute.created': {
      const dispute = event.data.object as Stripe.Dispute
      // Chargeback rights cannot be contracted away -- card networks allow
      // roughly 120 days whatever our terms say. Recording it keeps the loss
      // visible instead of surfacing later as a reconciliation hole.
      const charge =
        typeof dispute.charge === 'string' ? dispute.charge : dispute.charge?.id
      const paymentIntent =
        typeof dispute.payment_intent === 'string'
          ? dispute.payment_intent
          : dispute.payment_intent?.id

      const escrow = await prisma.escrowTransaction.findFirst({
        where: {
          status: { in: ['RELEASED', 'PARTIALLY_REFUNDED'] },
          OR: [
            { gatewayPaymentRef: paymentIntent ?? '__none__' },
            { gatewayPaymentRef: charge ?? '__none__' },
          ],
        },
        select: { id: true },
      })

      if (escrow) {
        await transitionEscrow({
          escrowId: escrow.id,
          to: 'CHARGED_BACK',
          action: 'CHARGEBACK_RECEIVED',
          actorClass: 'SYSTEM',
        })
      } else {
        // Worth knowing about even when it is not one of ours: an unmatched
        // chargeback is money leaving with no ledger row to explain it.
        console.warn('[webhook] chargeback with no matching escrow', dispute.id)
      }
      break
    }

    case 'account.updated': {
      const account = event.data.object as Stripe.Account
      const { matched, payoutsEnabled } = await syncConnectAccountState({
        stripeConnectAccountId: account.id,
        flags: {
          chargesEnabled: account.charges_enabled === true,
          payoutsEnabled: account.payouts_enabled === true,
        },
      })
      if (!matched) {
        // Ordinary, not an error: the account may belong to another
        // integration on the same Stripe account.
        console.debug('[webhook] account.updated for an unknown account', account.id)
      } else {
        console.info('[webhook] connect state synced', account.id, { payoutsEnabled })
      }
      break
    }

    default:
      // Not an error: Stripe sends event types nobody subscribed to. Recorded
      // at debug so an unexpected volume is at least visible.
      console.debug('[webhook] unhandled event type', event.type)
      break
  }

  return NextResponse.json({ received: true })
}

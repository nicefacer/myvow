import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import Stripe from 'stripe'
import {
  recordChargeback,
  recordEscrowChargeback,
  reverseChargeback,
  settleEscrowForLostChargeback,
  unfreezeEscrowForWonChargeback,
} from '@/lib/money/chargeback'
import { syncConnectAccountState } from '@/lib/escrow/connect-sync'
import { recordProcessorFeeQuietly } from '@/lib/escrow/processor-fee'
import { stripeGateway } from '@/lib/escrow/stripe-gateway'
import { openRetainerPeriod } from '@/lib/pricing/retainer-ledger'
import { dispatchCheckoutCompleted, settleListingFee } from '@/lib/stripe-checkout'
import { markSaleExpired, markSalePaid } from '@/lib/course-builder/sales'
import { markOrderExpired, markOrderPaid } from '@/lib/coach-products/orders'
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

/** The payment intent and charge ids of a dispute, whether Stripe sent bare ids or expanded objects. */
function disputeRefs(dispute: Stripe.Dispute): { paymentIntentId: string | null; chargeId: string | null } {
  const charge = typeof dispute.charge === 'string' ? dispute.charge : dispute.charge?.id
  const paymentIntent = typeof dispute.payment_intent === 'string' ? dispute.payment_intent : dispute.payment_intent?.id
  return { paymentIntentId: paymentIntent ?? null, chargeId: charge ?? null }
}

function disputeInput(dispute: Stripe.Dispute) {
  return { ...disputeRefs(dispute), amountCents: dispute.amount, disputeId: dispute.id }
}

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
    // expires. Scoped to coach_course and (Slice 22c) coach_product so other
    // kinds keep their behaviour.
    case 'checkout.session.async_payment_succeeded': {
      const session = event.data.object as Stripe.Checkout.Session
      if (session.metadata?.type === specFor('coach_course').metadataType) await markSalePaid(session)
      if (session.metadata?.type === specFor('coach_product').metadataType) await markOrderPaid(session)
      // Slice 25c: a delayed-method listing fee settles here, not at completion.
      if (session.metadata?.type === specFor('listing_fee').metadataType) await settleListingFee(session)
      break
    }

    case 'checkout.session.expired': {
      const session = event.data.object as Stripe.Checkout.Session
      if (session.metadata?.type === specFor('coach_course').metadataType) await markSaleExpired(session)
      if (session.metadata?.type === specFor('coach_product').metadataType) await markOrderExpired(session)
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

    // Disputes. Money moves on the events that say money moved, not on
    // "created": an inquiry (warning_*) moves none, and an inquiry that
    // escalates keeps its dispute id and sends funds_withdrawn, never a second
    // "created". Chargeback rights cannot be contracted away -- card networks
    // allow roughly 120 days whatever our terms say -- so a loss has to land
    // somewhere: whoever the money came from bears it (see recordChargeback).
    //
    //   created          no seller money; a counseling escrow still moves to
    //                    CHARGED_BACK as it always has.
    //   funds_withdrawn  the card network took the money: debit the seller, or
    //                    freeze a counseling escrow nobody was paid for yet.
    //   funds_reinstated the money came back: give the debit back and lift the
    //                    freeze (won only).
    //   closed           bookkeeping, a backstop for the two above, and the
    //                    one moment a frozen escrow closes as CHARGED_BACK.
    //
    // A frozen escrow is the one case the outcome decides rather than a
    // person: the buyer already has the money and the counselor was credited
    // nothing, so nobody is paid until the network says who kept it.
    //
    // The endpoint must be subscribed to funds_withdrawn and funds_reinstated
    // in the Stripe dashboard; an event it is not subscribed to is never sent,
    // so "created" says a debit is expected and "closed (lost)" records one that
    // never arrived, loudly.
    case 'charge.dispute.created': {
      const dispute = event.data.object as Stripe.Dispute
      const { paymentIntentId, chargeId } = disputeRefs(dispute)
      const escrow = await recordEscrowChargeback({ paymentIntentId, chargeId })
      console.info(
        '[webhook] dispute opened; any seller debit is recorded when charge.dispute.funds_withdrawn arrives (the endpoint must be subscribed to it)',
        dispute.id,
        dispute.status,
        { escrow: escrow.matched === 'escrow' }
      )
      break
    }

    case 'charge.dispute.funds_withdrawn': {
      const dispute = event.data.object as Stripe.Dispute
      const { matched } = await recordChargeback(disputeInput(dispute))
      if (matched === null) {
        // Worth knowing about even when it is not one of ours: an unmatched
        // chargeback is money leaving with no ledger row to explain it.
        console.warn('[webhook] chargeback with no matching sale', dispute.id)
      }
      break
    }

    case 'charge.dispute.funds_reinstated': {
      const dispute = event.data.object as Stripe.Dispute
      // Funds are also reinstated on a LOST dispute over a partly refunded
      // charge (the refunded part), which is no win; only a won dispute gives
      // the debit back.
      if (dispute.status === 'won') {
        const { reversed } = await reverseChargeback({ disputeId: dispute.id })
        // A counseling escrow frozen before it was released has no seller
        // debit to give back; what it needs is the freeze lifted, so that the
        // ordinary release path can pay a session that was delivered after
        // all. Separate call, because the two surfaces hold different things.
        const { unfrozen, keptDisputed } = await unfreezeEscrowForWonChargeback({ disputeId: dispute.id })
        console.info('[webhook] dispute funds reinstated', dispute.id, { reversed, unfrozen, keptDisputed })
      } else {
        console.info('[webhook] dispute funds reinstated without a win; no debit given back', dispute.id, dispute.status)
      }
      break
    }

    case 'charge.dispute.closed': {
      const dispute = event.data.object as Stripe.Dispute
      if (dispute.status === 'won') {
        // Backstop for funds_reinstated. Both ask for the same reversal, which
        // the ledger applies once (one CHARGEBACK_REVERSAL per debit, on the
        // unique index and an existence check under the wallet lock).
        const { reversed } = await reverseChargeback({ disputeId: dispute.id })
        const { unfrozen, keptDisputed } = await unfreezeEscrowForWonChargeback({ disputeId: dispute.id })
        console.info('[webhook] dispute won', dispute.id, { reversed, unfrozen, keptDisputed })
      } else if (dispute.status === 'lost') {
        // A lost dispute's debit already stands, recorded when funds_withdrawn
        // arrived. If it did not (the endpoint is not subscribed), this records
        // it now, once, and says so.
        const { debited } = await recordChargeback(disputeInput(dispute))
        if (debited > 0) {
          console.warn('[webhook] dispute lost with no seller debit recorded: charge.dispute.funds_withdrawn was not received; subscribe the endpoint to it', dispute.id)
        }
        // Then, and only now, a frozen counseling escrow closes as
        // CHARGED_BACK: the money is gone for good and the dispute is over, so
        // terminal is the right answer. Deliberately after recordChargeback,
        // which freezes and marks an escrow whose funds_withdrawn never
        // arrived -- so a missed event still lands in the right final state.
        const { chargedBack } = await settleEscrowForLostChargeback({ disputeId: dispute.id })
        console.info('[webhook] dispute lost', dispute.id, { chargedBack })
      } else {
        // Any other closing status (an inquiry closed, a charge refunded) changes
        // no money; recorded so it is visible if one ever needs a decision.
        console.info('[webhook] dispute closed without a reversal', dispute.id, dispute.status)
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

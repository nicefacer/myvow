import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import Stripe from 'stripe'
import { transitionEscrow } from '@/lib/escrow/ledger'
import { syncConnectAccountState } from '@/lib/escrow/connect-sync'
import { materializePackageSessions } from '@/lib/pricing/package-ledger'
import { openRetainerPeriod } from '@/lib/pricing/retainer-ledger'
import { kindFromMetadataType, type PaymentKind } from '@/lib/escrow/payment-kinds'
import {
  activateAiSubscription,
  markAiSubscriptionPastDue,
  downgradeAiSubscriptionToFree,
  isPaidAiTier,
} from '@/lib/ai-subscription'

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, { apiVersion: '2023-10-16' })
const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET!

/**
 * Dispatches one completed checkout to the handler for its payment kind.
 *
 * The `default` branch assigns `kind` to `never`, so this switch is
 * exhaustive by construction: a PaymentKind added to the registry without a
 * case here fails `tsc --noEmit` rather than silently no-opping in production.
 */
export async function handleCheckoutCompleted(
  kind: PaymentKind,
  session: Stripe.Checkout.Session
): Promise<void> {
  switch (kind) {
    case 'course_enrollment': {
      if (!session.metadata?.enrollmentId) return
      // updateMany rather than update: a redelivered event must not throw on
      // a row that has already moved on.
      await prisma.courseEnrollment.updateMany({
        where: { id: session.metadata.enrollmentId, status: 'PENDING_PAYMENT' },
        data: { status: 'ACTIVE' },
      })
      return
    }

    case 'counseling_package': {
      if (!session.metadata?.purchaseId) return
      // Idempotent: materializePackageSessions returns 0 without writing if
      // the sessions already exist, so a redelivered event cannot double them.
      await materializePackageSessions(session.metadata.purchaseId)
      return
    }

    case 'counseling_retainer': {
      if (!session.metadata?.subscriptionRecordId || typeof session.subscription !== 'string') {
        return
      }
      await prisma.retainerSubscription.updateMany({
        where: { id: session.metadata.subscriptionRecordId },
        data: { stripeSubscriptionId: session.subscription },
      })
      return
    }

    case 'provider_training': {
      if (!session.metadata?.subscriptionRecordId || typeof session.subscription !== 'string') {
        return
      }
      // Without this the record keeps its pending_<uuid> placeholder forever
      // and cancelTrainingSubscription can never reach Stripe -- which ROSCA
      // does not permit, since cancelling must be as easy as signing up.
      await prisma.trainingSubscription.updateMany({
        where: { id: session.metadata.subscriptionRecordId },
        data: { stripeSubscriptionId: session.subscription },
      })
      return
    }

    case 'counseling_session': {
      if (!session.metadata?.escrowId) return
      // Idempotent: transitionEscrow no-ops when the status already matches,
      // so a redelivered event produces one state change and one audit row.
      await transitionEscrow({
        escrowId: session.metadata.escrowId,
        to: 'HELD',
        action: 'PAYMENT_CONFIRMED',
        actorClass: 'SYSTEM',
      })
      return
    }

    case 'shop_order': {
      if (!session.metadata?.orderId) return
      await prisma.order.updateMany({
        where: { id: session.metadata.orderId },
        data: { paymentStatus: 'PAID', transactionId: session.payment_intent as string },
      })
      return
    }

    case 'ai_subscription': {
      const userId = session.metadata?.userId
      const tier = session.metadata?.tier
      if (!userId || !isPaidAiTier(tier)) return
      await activateAiSubscription({
        userId,
        tier,
        stripeCustomerId: typeof session.customer === 'string' ? session.customer : null,
        stripeSubscriptionId: typeof session.subscription === 'string' ? session.subscription : null,
      })
      return
    }

    default: {
      // Exhaustiveness guard: every PaymentKind must have a case above. If a
      // kind is later added to the registry without a branch here, `kind`
      // ceases to narrow to `never` and this assignment fails `tsc --noEmit` --
      // turning "recognized kind, silently unhandled" into a build error. The
      // throw is unreachable today (the caller has already rejected an
      // unrecognized type) but makes the guarantee observable at runtime too.
      const _exhaustive: never = kind
      throw new Error(`Unhandled payment kind: ${String(_exhaustive)}`)
    }
  }
}

/**
 * Resolves a completed-checkout session to its payment kind and dispatches it.
 *
 * An unrecognised or absent metadata type is money taken with nothing to
 * record it against: logged loudly, but not thrown and not retried -- no
 * version of this code will ever understand the payload, so asking Stripe to
 * redeliver it forever helps nobody. Extracted from POST so this exact
 * decision is unit-testable without a signed-request harness.
 */
export async function dispatchCheckoutCompleted(
  session: Stripe.Checkout.Session
): Promise<void> {
  const kind = kindFromMetadataType(session.metadata?.type)
  if (kind === null) {
    console.error('[webhook] checkout completed with an unrecognised metadata type', {
      sessionId: session.id,
      metadataType: session.metadata?.type ?? null,
    })
    return
  }
  await handleCheckoutCompleted(kind, session)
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

    case 'invoice.payment_succeeded': {
      const invoice = event.data.object as Stripe.Invoice
      const subscriptionId =
        typeof invoice.subscription === 'string' ? invoice.subscription : invoice.subscription?.id
      const line = invoice.lines?.data?.[0]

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
      }
      break
    }

    case 'customer.subscription.deleted': {
      const subscription = event.data.object as Stripe.Subscription
      // The period-end downgrade for a cancelled AI subscription. No-ops for
      // any subscription that is not an AI one; logged so an unexpected
      // volume of these is still visible.
      await downgradeAiSubscriptionToFree(subscription.id)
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

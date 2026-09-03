import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import Stripe from 'stripe'
import { transitionEscrow } from '@/lib/escrow/ledger'
import { syncConnectAccountState } from '@/lib/escrow/connect-sync'
import { materializePackageSessions } from '@/lib/pricing/package-ledger'
import { openRetainerPeriod } from '@/lib/pricing/retainer-ledger'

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
      const session = event.data.object as Stripe.Checkout.Session

      if (session.metadata?.type === 'course_enrollment' && session.metadata.enrollmentId) {
        // updateMany rather than update: a redelivered event must not throw on
        // a row that has already moved on.
        await prisma.courseEnrollment.updateMany({
          where: { id: session.metadata.enrollmentId, status: 'PENDING_PAYMENT' },
          data: { status: 'ACTIVE' },
        })
      }

      if (session.metadata?.type === 'counseling_package' && session.metadata.purchaseId) {
        // Idempotent: materializePackageSessions returns 0 without writing if
        // the sessions already exist, so a redelivered event cannot double them.
        await materializePackageSessions(session.metadata.purchaseId)
      }

      if (
        session.metadata?.type === 'counseling_retainer' &&
        session.metadata.subscriptionRecordId &&
        typeof session.subscription === 'string'
      ) {
        await prisma.retainerSubscription.updateMany({
          where: { id: session.metadata.subscriptionRecordId },
          data: { stripeSubscriptionId: session.subscription },
        })
      }

      if (session.metadata?.type === 'counseling_escrow' && session.metadata.escrowId) {
        // Idempotent: transitionEscrow no-ops when the status already matches,
        // so a redelivered event produces one state change and one audit row.
        await transitionEscrow({
          escrowId: session.metadata.escrowId,
          to: 'HELD',
          action: 'PAYMENT_CONFIRMED',
          actorClass: 'SYSTEM',
        })
      }

      if (session.metadata?.type === 'shop') {
        await prisma.order.updateMany({
          where: { id: session.metadata?.orderId },
          data: { paymentStatus: 'PAID', transactionId: session.payment_intent as string },
        })
      }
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
      }
      break
    }

    case 'customer.subscription.deleted': {
      const subscription = event.data.object as Stripe.Subscription
      console.log(`Subscription ${subscription.id} cancelled for customer ${subscription.customer}`)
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
  }

  return NextResponse.json({ received: true })
}

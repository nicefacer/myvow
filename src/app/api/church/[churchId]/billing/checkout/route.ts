import { NextResponse } from 'next/server'
import Stripe from 'stripe'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { canAdminister, membershipFor } from '@/lib/church/membership'
import {
  hasLiveChurchSubscription,
  isSellableChurchTier,
  priceIdForChurchTier,
} from '@/lib/church/subscription'
import { specFor } from '@/lib/escrow/payment-kinds'

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY || 'sk_test_mock', {
  apiVersion: '2023-10-16' as any,
})

/**
 * Starts a Stripe subscription checkout for a church plan.
 *
 * Mirrors POST /api/stripe/checkout for member plans: this route only STARTS
 * the session. The plan, seats and billing status change solely in response
 * to Stripe's signed checkout.session.completed webhook, so a client request
 * can never grant a church a plan.
 *
 * Only an ACTIVE church administrator may start it.
 */
export async function POST(req: Request, { params }: { params: Promise<{ churchId: string }> }) {
  const { churchId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const actor = await membershipFor(session.user.email, churchId)
  if (!actor || actor.status !== 'ACTIVE' || !canAdminister(actor.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { tier } = await req.json().catch(() => ({}))
  if (!isSellableChurchTier(tier)) {
    return NextResponse.json(
      { error: 'Choose the Community or Impact plan. Enterprise is arranged with our team.' },
      { status: 400 }
    )
  }

  const church = await prisma.church.findUnique({
    where: { id: churchId },
    select: {
      name: true,
      contactEmail: true,
      stripeCustomerId: true,
      stripeSubscriptionId: true,
      billingStatus: true,
    },
  })
  if (!church) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  // A second live subscription would bill the church twice. A plan change goes
  // through the Stripe billing portal (Manage billing) instead.
  if (hasLiveChurchSubscription(church)) {
    return NextResponse.json(
      { error: 'Your church already has an active plan. Use Manage billing to change it.' },
      { status: 409 }
    )
  }

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'
  const metadataType = specFor('church_subscription').metadataType
  const metadata = { type: metadataType, churchId, tier, startedByUserId: actor.userId }

  try {
    const checkout = await stripe.checkout.sessions.create({
      mode: 'subscription',
      line_items: [{ price: priceIdForChurchTier(tier), quantity: 1 }],
      // Reuse the church's Stripe customer after a lapse, so its invoices stay
      // in one place; otherwise Stripe creates one from this email.
      ...(church.stripeCustomerId
        ? { customer: church.stripeCustomerId }
        : { customer_email: church.contactEmail ?? session.user.email }),
      client_reference_id: churchId,
      metadata,
      subscription_data: { metadata, description: `MyVow church plan - ${church.name}` },
      success_url: `${baseUrl}/church/dashboard?billing=success`,
      cancel_url: `${baseUrl}/church/dashboard?billing=cancelled`,
    })
    if (!checkout.url) throw new Error('Stripe returned a session with no URL')
    return NextResponse.json({ url: checkout.url })
  } catch (error) {
    console.error('[church-checkout] error:', error)
    return NextResponse.json({ error: 'Could not start checkout.' }, { status: 500 })
  }
}

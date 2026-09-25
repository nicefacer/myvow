import { NextRequest, NextResponse } from 'next/server'
import Stripe from 'stripe'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { withRls } from '@/lib/rls'
import { isPaidAiTier, priceIdForTier } from '@/lib/ai-subscription'
import { requireContactDetails } from '@/lib/contact-details-guard'

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY || 'sk_test_mock', {
  apiVersion: '2023-10-16' as any,
})

/**
 * Starts a real Stripe subscription checkout for a ChatRestore paid tier. This
 * route only STARTS the session; the tier itself is granted solely by the
 * signed checkout.session.completed webhook, so a client cannot self-grant.
 */
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  const userId = (session?.user as any)?.id
  if (!session?.user || !userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { tier } = await req.json().catch(() => ({}))
  if (!isPaidAiTier(tier)) {
    return NextResponse.json({ error: 'Invalid tier' }, { status: 400 })
  }

  // A paying client must be reachable: require contact details before checkout.
  const gate = await requireContactDetails(userId, { redirect: '/client/dashboard/settings' })
  if (gate) return gate

  // Refuse to start a second subscription while one is live. An upsert on
  // userId would overwrite stripeSubId and orphan the old Stripe subscription
  // to bill forever. A tier switch is cancel-then-resubscribe for now.
  // covenant_subscriptions is a Phase-1 RLS table (Slice 7); this is the
  // caller checking their own subscription before starting checkout.
  const existing = await withRls(userId, 'MEMBER', (tx) =>
    tx.covenantSubscription.findUnique({
      where: { userId },
      select: { stripeSubId: true, status: true },
    })
  )
  if (existing?.stripeSubId && (existing.status === 'ACTIVE' || existing.status === 'PAST_DUE')) {
    return NextResponse.json(
      { error: 'You already have an active subscription. Cancel it first to change plans.' },
      { status: 409 }
    )
  }

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'

  try {
    const checkout = await stripe.checkout.sessions.create({
      mode: 'subscription',
      line_items: [{ price: priceIdForTier(tier), quantity: 1 }],
      customer_email: session.user.email ?? undefined,
      client_reference_id: userId,
      metadata: { type: 'ai_subscription', userId, tier },
      subscription_data: { metadata: { type: 'ai_subscription', userId, tier } },
      success_url: `${baseUrl}/chatrestore/chat?upgraded=1`,
      cancel_url: `${baseUrl}/chatrestore/chat`,
    })
    if (!checkout.url) throw new Error('Stripe returned a session with no URL')
    return NextResponse.json({ url: checkout.url })
  } catch (error) {
    console.error('[ai-checkout] error:', error)
    return NextResponse.json({ error: 'Could not start checkout.' }, { status: 500 })
  }
}

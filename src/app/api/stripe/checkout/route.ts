import { NextRequest, NextResponse } from 'next/server'
import Stripe from 'stripe'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { withRls } from '@/lib/rls'
import { isPaidAiTier, priceIdForTier } from '@/lib/ai-subscription'
import { requireContactDetails } from '@/lib/contact-details-guard'
import { brandForRequest } from '@/lib/auth-brand'
import { chatrestoreSiteHref, mainSiteUrl } from '@/lib/site-urls'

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

  // Where Stripe sends the member back, decided by the host they started on.
  //
  // This was `${NEXT_PUBLIC_APP_URL}/chatrestore/chat` for everybody, which is
  // the main site -- so somebody who bought a ChatRestore tier on
  // chatrestore.<host> was returned to a different product's marketing page
  // after paying, and on their own host that path rewrites into the /ai tree
  // where it does not exist at all. Same shape of bug as the verification
  // email this branch's predecessor fixed: a link built from one product's
  // origin and handed to the other's customer.
  //
  // The brand comes from the same Host-header seam the account mail uses
  // (src/lib/auth-brand.ts), so the router, the mail and the payment return
  // cannot disagree about which product a person is in.
  const returnTo =
    brandForRequest(req) === 'CHATRESTORE'
      ? { ok: chatrestoreSiteHref('/app?upgraded=1'), cancelled: chatrestoreSiteHref('/app/upgrade') }
      : {
          ok: `${mainSiteUrl()}/chatrestore/chat?upgraded=1`,
          cancelled: `${mainSiteUrl()}/chatrestore/chat`,
        }

  try {
    const checkout = await stripe.checkout.sessions.create({
      mode: 'subscription',
      line_items: [{ price: priceIdForTier(tier), quantity: 1 }],
      customer_email: session.user.email ?? undefined,
      client_reference_id: userId,
      metadata: { type: 'ai_subscription', userId, tier },
      subscription_data: { metadata: { type: 'ai_subscription', userId, tier } },
      success_url: returnTo.ok,
      cancel_url: returnTo.cancelled,
    })
    if (!checkout.url) throw new Error('Stripe returned a session with no URL')
    return NextResponse.json({ url: checkout.url })
  } catch (error) {
    console.error('[ai-checkout] error:', error)
    return NextResponse.json({ error: 'Could not start checkout.' }, { status: 500 })
  }
}

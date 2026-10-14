import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { withRls } from '@/lib/rls'
import { stripeGateway } from '@/lib/escrow/stripe-gateway'

/**
 * Cancels the caller's own AI subscription at period end. The tier is kept
 * until the paid period ends; the downgrade to FREE arrives on the
 * customer.subscription.deleted webhook. Never downgrades immediately.
 */
export async function POST() {
  const session = await getServerSession(authOptions)
  const userId = (session?.user as any)?.id
  if (!session?.user || !userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  // covenant_subscriptions is a Phase-1 RLS table (Slice 7); this is the
  // caller cancelling their own subscription, so it reads through the
  // restricted app role. The role value doesn't affect this table's
  // owner-only policy, so 'MEMBER' is used rather than an extra lookup.
  const sub = await withRls(userId, 'MEMBER', (tx) =>
    tx.covenantSubscription.findUnique({
      where: { userId },
      select: { stripeSubId: true, status: true },
    })
  )
  if (!sub?.stripeSubId) {
    return NextResponse.json({ error: 'No active subscription to cancel.' }, { status: 400 })
  }

  try {
    const { cancelAt } = await stripeGateway.cancelSubscriptionAtPeriodEnd(sub.stripeSubId)
    return NextResponse.json({ cancelAt })
  } catch (err) {
    console.error('[ai-cancel] failed', err)
    return NextResponse.json({ error: 'Could not cancel the subscription.' }, { status: 500 })
  }
}

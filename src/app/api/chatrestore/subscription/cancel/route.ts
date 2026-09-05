import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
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

  const sub = await prisma.covenantSubscription.findUnique({
    where: { userId },
    select: { stripeSubId: true, status: true },
  })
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

import { NextResponse } from 'next/server'
import Stripe from 'stripe'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { canAdminister, membershipFor } from '@/lib/church/membership'

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY || 'sk_test_mock', {
  apiVersion: '2023-10-16' as any,
})

/**
 * Opens Stripe's hosted billing portal for a church: update the card, see
 * invoices, change plan or cancel. Cancelling must be as easy as subscribing,
 * and the portal makes it one click. Any change made there reaches MyVow
 * through the signed webhook, never through this route.
 */
export async function POST(_req: Request, { params }: { params: Promise<{ churchId: string }> }) {
  const { churchId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const actor = await membershipFor(session.user.email, churchId)
  if (!actor || actor.status !== 'ACTIVE' || !canAdminister(actor.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const church = await prisma.church.findUnique({
    where: { id: churchId },
    select: { stripeCustomerId: true },
  })
  if (!church?.stripeCustomerId) {
    return NextResponse.json({ error: 'This church has no billing account yet.' }, { status: 404 })
  }

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'
  try {
    const portal = await stripe.billingPortal.sessions.create({
      customer: church.stripeCustomerId,
      return_url: `${baseUrl}/church/dashboard`,
    })
    return NextResponse.json({ url: portal.url })
  } catch (error) {
    console.error('[church-billing-portal] error:', error)
    return NextResponse.json({ error: 'Could not open billing.' }, { status: 500 })
  }
}

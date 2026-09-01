import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { stripe } from '@/lib/stripe'
import { stripeGateway } from '@/lib/escrow/stripe-gateway'

/**
 * Starts or resumes Stripe Express onboarding.
 *
 * Stripe collects the counselor's identity and bank details on its own hosted
 * pages and files their 1099s. MyVow never sees any of it, which is the point:
 * counselor banking data is a liability we have no reason to hold.
 */
export async function POST() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  })
  const counselor = user
    ? await prisma.counselor.findUnique({
        where: { userId: user.id },
        select: { id: true, emailAddress: true, stripeConnectAccountId: true },
      })
    : null
  if (!counselor) return NextResponse.json({ error: 'Not a counselor' }, { status: 403 })

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'

  try {
    let accountId = counselor.stripeConnectAccountId
    if (!accountId) {
      const account = await stripe.accounts.create({
        type: 'express',
        email: counselor.emailAddress,
        capabilities: { transfers: { requested: true } },
      })
      accountId = account.id
      await prisma.counselor.update({
        where: { id: counselor.id },
        data: { stripeConnectAccountId: accountId },
      })
    }

    const { url } = await stripeGateway.createOnboardingLink({
      connectAccountId: accountId,
      returnUrl: `${baseUrl}/coach/provider-dashboard?onboarding=done`,
      refreshUrl: `${baseUrl}/coach/provider-dashboard?onboarding=retry`,
    })
    return NextResponse.json({ url })
  } catch (err) {
    console.error('[connect] onboarding failed', err)
    return NextResponse.json({ error: 'Could not start onboarding.' }, { status: 500 })
  }
}

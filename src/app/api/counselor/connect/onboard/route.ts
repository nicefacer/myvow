import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { stripe } from '@/lib/stripe'
import { stripeGateway } from '@/lib/escrow/stripe-gateway'
import { syncConnectAccountState } from '@/lib/escrow/connect-sync'

/**
 * The signed-in user's counselor record, or the response to return instead.
 *
 * Both handlers in this file need the same three-step lookup. One copy, so a
 * change to how a counselor is identified cannot apply to only half the route.
 */
async function requireCounselor(): Promise<
  | { ok: true; counselor: { id: string; emailAddress: string; stripeConnectAccountId: string | null } }
  | { ok: false; response: NextResponse }
> {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return { ok: false, response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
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
  if (!counselor) {
    return { ok: false, response: NextResponse.json({ error: 'Not a counselor' }, { status: 403 }) }
  }

  return { ok: true, counselor }
}

/**
 * Starts or resumes Stripe Express onboarding.
 *
 * Stripe collects the counselor's identity and bank details on its own hosted
 * pages and files their 1099s. MyVow never sees any of it, which is the point:
 * counselor banking data is a liability we have no reason to hold.
 */
export async function POST() {
  const found = await requireCounselor()
  if (!found.ok) return found.response
  const counselor = found.counselor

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

/**
 * Reconciles Connect state on the onboarding return.
 *
 * Same write as the account.updated webhook, different trigger. Neither a
 * dropped webhook nor an abandoned redirect should leave payoutsEnabled wrong
 * indefinitely, so both paths exist and both are idempotent.
 */
export async function GET() {
  const found = await requireCounselor()
  if (!found.ok) return found.response

  const accountId = found.counselor.stripeConnectAccountId
  if (!accountId) {
    // Onboarding was never started, so there is nothing to reconcile.
    return NextResponse.json({ payoutsEnabled: false })
  }

  try {
    const account = await stripe.accounts.retrieve(accountId)
    const { payoutsEnabled } = await syncConnectAccountState({
      stripeConnectAccountId: accountId,
      flags: {
        chargesEnabled: account.charges_enabled === true,
        payoutsEnabled: account.payouts_enabled === true,
      },
    })
    return NextResponse.json({ payoutsEnabled })
  } catch (err) {
    console.error('[connect] reconciliation failed', err)
    return NextResponse.json({ error: 'Could not check onboarding status.' }, { status: 500 })
  }
}

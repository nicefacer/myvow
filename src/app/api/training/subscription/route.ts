import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import {
  createTrainingSubscription,
  TRAINING_ANNUAL_PRICE_CENTS,
} from '@/lib/training/subscription'
import { buildTrainingTerms } from '@/lib/pricing/rosca'
import { stripeGateway } from '@/lib/escrow/stripe-gateway'
import { clientIpFrom, userAgentFrom } from '@/lib/client-headers'

const bodySchema = z.object({
  /**
   * Separate, affirmative consent to automatic renewal. ROSCA requires it to
   * be its own act, not bundled into a general terms acceptance.
   */
  acknowledgedAutoRenewal: z.literal(true),
})

/**
 * The disclosure, readable before anyone commits to anything.
 *
 * Public by design: gating the terms behind a paywall would defeat
 * "disclosed before billing information is collected".
 */
export async function GET() {
  return NextResponse.json({
    annualPriceCents: TRAINING_ANNUAL_PRICE_CENTS,
    currency: 'USD',
    termsText: buildTrainingTerms({
      annualPriceCents: TRAINING_ANNUAL_PRICE_CENTS,
      currency: 'USD',
    }),
  })
}

export async function POST(req: Request) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Please confirm you understand this renews automatically each year.' },
      { status: 400 }
    )
  }

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  })
  const counselor = user
    ? await prisma.counselor.findUnique({ where: { userId: user.id }, select: { id: true } })
    : null
  if (!counselor) return NextResponse.json({ error: 'Not a counselor' }, { status: 403 })

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'

  try {
    const result = await createTrainingSubscription({
      counselorId: counselor.id,
      clientEmail: session.user.email,
      acknowledged: parsed.data.acknowledgedAutoRenewal,
      ipAddress: clientIpFrom(req.headers),
      userAgent: userAgentFrom(req.headers),
      successUrl: `${baseUrl}/coach/provider-dashboard/training?subscribed=1`,
      cancelUrl: `${baseUrl}/coach/provider-dashboard/training`,
      gateway: stripeGateway,
    })
    return NextResponse.json(result, { status: 201 })
  } catch (err) {
    console.error('[training] subscription failed', err)
    return NextResponse.json({ error: 'Could not start this subscription.' }, { status: 500 })
  }
}

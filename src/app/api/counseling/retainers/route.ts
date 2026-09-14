import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { createRetainer } from '@/lib/pricing/retainer-ledger'
import { buildRetainerTerms } from '@/lib/pricing/rosca'
import { stripeGateway } from '@/lib/escrow/stripe-gateway'
import { requireClinicalGates } from '@/lib/consent'
import { clinicalGateRefusal } from '@/lib/clinical-gate-response'
import { clientIpFrom, userAgentFrom } from '@/lib/client-headers'

const bodySchema = z.object({
  counselorId: z.string().uuid(),
  serviceId: z.string(),
  /**
   * The client's separate, affirmative agreement to automatic renewal.
   * Deliberately its own field: ROSCA requires consent to the negative-option
   * feature specifically, not bundled into a general terms acceptance.
   */
  acknowledgedAutoRenewal: z.literal(true),
})

export async function POST(req: Request) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Please confirm you understand this renews automatically each month.' },
      { status: 400 }
    )
  }

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { subjectId: true },
  })
  if (!user?.subjectId) {
    return NextResponse.json({ error: 'Account is not provisioned' }, { status: 409 })
  }

  const service = await prisma.coachService.findUnique({
    where: { id: parsed.data.serviceId },
    select: { id: true, title: true, priceCents: true, currency: true, pricingModel: true },
  })
  if (!service) return NextResponse.json({ error: 'Unknown service' }, { status: 404 })
  if (service.pricingModel !== 'RETAINER') {
    return NextResponse.json({ error: 'This service is not a monthly retainer.' }, { status: 400 })
  }

  const counselor = await prisma.counselor.findUnique({
    where: { id: parsed.data.counselorId },
    // providerType rides along on the row this route already fetches, so the
    // clinical gate below costs no extra query.
    select: { firstName: true, lastName: true, providerType: true },
  })
  if (!counselor) return NextResponse.json({ error: 'Unknown counselor' }, { status: 404 })

  // Before the subscription or the checkout exists. A monthly retainer with a
  // clinical therapist is an open-ended covered-entity relationship that
  // renews itself, so the notice is owed no later than the first month under
  // 45 CFR 164.520(c)(2)(i), and a therapist with no business associate
  // agreement may not lawfully receive the member's information at all.
  // Pastoral retainers pass straight through.
  try {
    await requireClinicalGates({
      counselorId: parsed.data.counselorId,
      subjectId: user.subjectId,
      providerType: counselor.providerType,
    })
  } catch (err) {
    const refusal = clinicalGateRefusal(err, {
      subjectId: user.subjectId,
      route: 'counseling/retainers',
    })
    if (refusal) return refusal
    console.error('[retainer] clinical gate failed', err)
    return NextResponse.json({ error: 'Could not start this arrangement.' }, { status: 500 })
  }

  // The terms are rebuilt server-side from the same inputs the client was
  // shown, so a tampered client cannot store a weaker disclosure as evidence.
  const termsText = buildRetainerTerms({
    counselorName: `${counselor.firstName} ${counselor.lastName}`,
    monthlyPriceCents: service.priceCents,
    currency: service.currency,
  })

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'

  try {
    const { subscriptionId, checkoutUrl } = await createRetainer({
      subjectId: user.subjectId,
      counselorId: parsed.data.counselorId,
      serviceId: service.id,
      monthlyPriceCents: service.priceCents,
      currency: service.currency,
      clientEmail: session.user.email,
      termsText,
      acknowledged: parsed.data.acknowledgedAutoRenewal,
      ipAddress: clientIpFrom(req.headers),
      userAgent: userAgentFrom(req.headers),
      successUrl: `${baseUrl}/counseling/retainer/success`,
      cancelUrl: `${baseUrl}/coach`,
      gateway: stripeGateway,
    })
    return NextResponse.json({ subscriptionId, checkoutUrl }, { status: 201 })
  } catch (err) {
    console.error('[retainer] subscribe failed', err)
    return NextResponse.json({ error: 'Could not start this arrangement.' }, { status: 500 })
  }
}

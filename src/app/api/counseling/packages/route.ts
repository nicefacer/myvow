import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { createPackagePurchase } from '@/lib/pricing/package-ledger'
import { stripeGateway } from '@/lib/escrow/stripe-gateway'
import { requireClinicalGates } from '@/lib/consent'
import { clinicalGateRefusal } from '@/lib/clinical-gate-response'

const bodySchema = z.object({
  counselorId: z.string().uuid(),
  serviceId: z.string(),
})

export async function POST(req: Request) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { subjectId: true },
  })
  if (!user?.subjectId) {
    return NextResponse.json({ error: 'Account is not provisioned' }, { status: 409 })
  }

  // Before anything is charged or written. A package is a block of clinical
  // sessions bought up front, so it is first service delivery with more of it:
  // the notice is owed by then under 45 CFR 164.520(c)(2)(i), and a therapist
  // with no business associate agreement may not lawfully receive the member's
  // information at all. Pastoral packages pass straight through.
  try {
    await requireClinicalGates({
      counselorId: parsed.data.counselorId,
      subjectId: user.subjectId,
    })
  } catch (err) {
    const refusal = clinicalGateRefusal(err, {
      subjectId: user.subjectId,
      route: 'counseling/packages',
    })
    if (refusal) return refusal
    // An unknown counselor or a database failure. The message can name a
    // counselor, so it is logged rather than returned.
    console.error('[package] clinical gate failed', err)
    return NextResponse.json({ error: 'Could not start this purchase.' }, { status: 500 })
  }

  // Price and session count come from the service row, never the request.
  const service = await prisma.coachService.findUnique({
    where: { id: parsed.data.serviceId },
    select: {
      id: true,
      title: true,
      priceCents: true,
      currency: true,
      pricingModel: true,
      packageSessionCount: true,
    },
  })
  if (!service) return NextResponse.json({ error: 'Unknown service' }, { status: 404 })
  if (service.pricingModel !== 'PACKAGE' || !service.packageSessionCount) {
    return NextResponse.json({ error: 'This service is not sold as a package.' }, { status: 400 })
  }

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'

  try {
    const { purchaseId, checkoutUrl } = await createPackagePurchase({
      subjectId: user.subjectId,
      counselorId: parsed.data.counselorId,
      serviceId: service.id,
      sessionCount: service.packageSessionCount,
      totalCents: service.priceCents,
      currency: service.currency,
      clientEmail: session.user.email,
      successUrl: `${baseUrl}/counseling/booking/success?session={CHECKOUT_SESSION_ID}`,
      cancelUrl: `${baseUrl}/coach`,
      gateway: stripeGateway,
    })
    return NextResponse.json({ purchaseId, checkoutUrl }, { status: 201 })
  } catch (err) {
    console.error('[package] purchase failed', err)
    return NextResponse.json({ error: 'Could not start this purchase.' }, { status: 500 })
  }
}

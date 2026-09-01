import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { createPackagePurchase } from '@/lib/pricing/package-ledger'
import { stripeGateway } from '@/lib/escrow/stripe-gateway'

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
      productName: `${service.title} (${service.packageSessionCount} sessions)`,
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

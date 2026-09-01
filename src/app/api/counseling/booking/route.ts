import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { createBooking } from '@/lib/escrow/ledger'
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

  // Subject and price both come from the server. A price in the request body
  // would let a client name their own.
  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { subjectId: true },
  })
  if (!user?.subjectId) {
    return NextResponse.json({ error: 'Account is not provisioned' }, { status: 409 })
  }

  const service = await prisma.coachService.findUnique({
    where: { id: parsed.data.serviceId },
    select: { id: true, title: true, price: true, currency: true },
  })
  if (!service) return NextResponse.json({ error: 'Unknown service' }, { status: 404 })

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'

  try {
    const { escrowId, checkoutUrl } = await createBooking({
      subjectId: user.subjectId,
      counselorId: parsed.data.counselorId,
      serviceId: service.id,
      amountCents: Math.round(Number(service.price) * 100),
      currency: service.currency,
      productName: service.title,
      clientEmail: session.user.email,
      // Stripe substitutes the session id into this single-braced placeholder.
      successUrl: `${baseUrl}/counseling/booking/success?session={CHECKOUT_SESSION_ID}`,
      cancelUrl: `${baseUrl}/coach`,
      gateway: stripeGateway,
    })
    return NextResponse.json({ escrowId, checkoutUrl }, { status: 201 })
  } catch (err) {
    // Can name an unapproved or un-onboarded counselor, so it is logged only.
    console.error('[booking] failed', err)
    return NextResponse.json({ error: 'Could not start this booking.' }, { status: 500 })
  }
}

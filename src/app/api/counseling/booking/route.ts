import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { createBooking } from '@/lib/escrow/ledger'
import { stripeGateway } from '@/lib/escrow/stripe-gateway'
import { resolveBookingPrice } from '@/lib/pricing/models'
import { resolveDiscount } from '@/lib/pricing/redeem'
import { requireClinicalGates } from '@/lib/consent'
import { clinicalGateRefusal } from '@/lib/clinical-gate-response'

const bodySchema = z.object({
  counselorId: z.string().uuid(),
  serviceId: z.string(),
  /** Required for SLIDING_SCALE services, ignored otherwise. */
  chosenAmountCents: z.number().int().min(0).optional(),
  discountCode: z.string().max(40).optional(),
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

  // Before anything is priced, charged or written. Paying a clinical therapist
  // through escrow is first service delivery: the member acquires a therapist,
  // their email reaches the payment gateway, and the escrow row outlives the
  // request. 45 CFR 164.520(c)(2)(i) wants the notice in their hands no later
  // than that, and a therapist with no business associate agreement may not
  // lawfully receive their information at all. Pastoral bookings pass straight
  // through -- coaching is not a covered-entity relationship.
  try {
    await requireClinicalGates({
      counselorId: parsed.data.counselorId,
      subjectId: user.subjectId,
    })
  } catch (err) {
    const refusal = clinicalGateRefusal(err, {
      subjectId: user.subjectId,
      route: 'counseling/booking',
    })
    if (refusal) return refusal
    // Anything else here is an unknown counselor or a database failure. The
    // message can name a counselor, so it is logged rather than returned.
    console.error('[booking] clinical gate failed', err)
    return NextResponse.json({ error: 'Could not start this booking.' }, { status: 500 })
  }

  const service = await prisma.coachService.findUnique({
    where: { id: parsed.data.serviceId },
    select: {
      id: true,
      title: true,
      priceCents: true,
      currency: true,
      pricingModel: true,
      minPriceCents: true,
      maxPriceCents: true,
      introPerClientLimit: true,
    },
  })
  if (!service) return NextResponse.json({ error: 'Unknown service' }, { status: 404 })

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'

  const priced = resolveBookingPrice(
    {
      pricingModel: service.pricingModel,
      priceCents: service.priceCents,
      minPriceCents: service.minPriceCents,
      maxPriceCents: service.maxPriceCents,
    },
    parsed.data.chosenAmountCents ?? null
  )
  if (priced.status === 'REJECTED') {
    const message =
      priced.reason === 'BELOW_MINIMUM'
        ? 'Please choose an amount at or above this counselor’s minimum.'
        : priced.reason === 'ABOVE_MAXIMUM'
          ? 'Please choose an amount within this counselor’s range.'
          : priced.reason === 'WRONG_BOOKING_ROUTE'
          ? 'This is sold as a package or a monthly arrangement, not a single session.'
          : 'Please choose what you would like to pay for this session.'
    return NextResponse.json({ error: message }, { status: 400 })
  }

  // A free consultation must not be bookable repeatedly.
  if (service.pricingModel === 'INTRO') {
    const priorIntros = await prisma.escrowTransaction.count({
      where: { subjectId: user.subjectId, serviceId: service.id },
    })
    if (priorIntros >= service.introPerClientLimit) {
      return NextResponse.json(
        { error: 'You have already booked this counselor’s introductory consultation.' },
        { status: 409 }
      )
    }
  }

  const discount = await resolveDiscount({
    code: parsed.data.discountCode ?? null,
    counselorId: parsed.data.counselorId,
    currency: service.currency,
    grossCents: priced.grossCents,
    subjectId: user.subjectId,
  })
  if (discount.error) {
    return NextResponse.json({ error: discount.error }, { status: 400 })
  }

  try {
    const { escrowId, checkoutUrl } = await createBooking({
      subjectId: user.subjectId,
      counselorId: parsed.data.counselorId,
      serviceId: service.id,
      grossCents: priced.grossCents,
      discountCents: discount.discountCents,
      discountCodeId: discount.codeId,
      currency: service.currency,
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

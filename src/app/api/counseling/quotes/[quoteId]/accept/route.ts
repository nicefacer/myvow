import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { canAcceptQuote } from '@/lib/pricing/quotes'
import { createBooking } from '@/lib/escrow/ledger'
import { stripeGateway } from '@/lib/escrow/stripe-gateway'
import { requireClinicalGates } from '@/lib/consent'
import { clinicalGateRefusal } from '@/lib/clinical-gate-response'

/**
 * Turns an accepted quote into an ordinary escrow booking.
 *
 * Deliberately reuses createBooking rather than inventing a parallel payment
 * path: a quote is a price, not a different kind of money, so it gets the same
 * escrow, the same completion window, the same dispute path and the same
 * protections as any other booking.
 */
export async function POST(req: Request, { params }: { params: Promise<{ quoteId: string }> }) {
  const { quoteId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const quote = await prisma.serviceQuote.findUnique({
    where: { id: quoteId },
    select: {
      id: true,
      status: true,
      expiresAt: true,
      subjectId: true,
      counselorId: true,
      title: true,
      amountCents: true,
      currency: true,
    },
  })
  if (!quote) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { subjectId: true },
  })
  // A quote is addressed to one person; nobody else may accept it.
  if (!user?.subjectId || user.subjectId !== quote.subjectId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const verdict = canAcceptQuote({ status: quote.status, expiresAt: quote.expiresAt }, new Date())
  if (verdict.status === 'REJECTED') {
    return NextResponse.json(
      {
        error:
          verdict.reason === 'QUOTE_EXPIRED'
            ? 'This quote has expired. Ask your counselor to send a new one.'
            : 'This quote is no longer open.',
      },
      { status: 409 }
    )
  }

  // Before the escrow exists and before the quote is marked accepted. A quote
  // is a price, not a different kind of engagement: accepting one from a
  // clinical therapist starts the same covered-entity relationship a booking
  // does, so it owes the same notice under 45 CFR 164.520(c)(2)(i) and the
  // same signed business associate agreement. The counselor comes off the
  // quote, never the request. Pastoral quotes pass straight through.
  try {
    await requireClinicalGates({
      counselorId: quote.counselorId,
      subjectId: user.subjectId,
    })
  } catch (err) {
    const refusal = clinicalGateRefusal(err, {
      subjectId: user.subjectId,
      route: 'counseling/quotes/accept',
    })
    if (refusal) return refusal
    console.error('[quote] clinical gate failed', err)
    return NextResponse.json({ error: 'Could not start this booking.' }, { status: 500 })
  }

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'

  try {
    const { escrowId, checkoutUrl } = await createBooking({
      subjectId: user.subjectId,
      counselorId: quote.counselorId,
      // A quote is not tied to a listed service; its own deliverables and
      // exclusions were agreed and hashed when it was sent.
      serviceId: null,
      grossCents: quote.amountCents,
      discountCents: 0,
      discountCodeId: null,
      currency: quote.currency,
      clientEmail: session.user.email,
      successUrl: `${baseUrl}/counseling/booking/success?session={CHECKOUT_SESSION_ID}`,
      cancelUrl: `${baseUrl}/coach`,
      gateway: stripeGateway,
    })

    await prisma.serviceQuote.update({
      where: { id: quoteId },
      data: { status: 'ACCEPTED', acceptedEscrowId: escrowId },
    })

    return NextResponse.json({ escrowId, checkoutUrl }, { status: 201 })
  } catch (err) {
    console.error('[quote] acceptance failed', err)
    return NextResponse.json({ error: 'Could not start this booking.' }, { status: 500 })
  }
}

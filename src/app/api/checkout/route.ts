import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { createShopCheckout, createOneTimeCheckout } from '@/lib/stripe'
import { rateLimit } from '@/lib/rate-limit'
import { feeTierFor, isPromotionFeeTier } from '@/lib/pricing/promotion-fees'
import { activeListingFee, isPaidListing } from '@/lib/listings/listings'
import { specFor } from '@/lib/escrow/payment-kinds'
import { requireContactDetails } from '@/lib/contact-details-guard'

const DEFAULT_BASE_URL = process.env.NEXT_PUBLIC_APP_URL ?? process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000'

export async function POST(request: NextRequest) {
  const ip = request.headers.get('x-forwarded-for') ?? 'unknown'
  const { success } = rateLimit({ key: `checkout:${ip}`, limit: 10, windowMs: 60_000 })
  if (!success) return NextResponse.json({ error: 'Too many requests' }, { status: 429 })

  const body = await request.json()
  const { type } = body

  if (type === 'shop') {
    const { items, beneficiaryEmail } = body
    let { orderId } = body
    if (!items?.length) return NextResponse.json({ error: 'No items provided' }, { status: 400 })

    // Pay-for-a-friend (Slice 5 item 6): the signed-in caller pays, but the
    // order -- and the goods -- belong to the friend. Requires an Order row
    // to carry that attribution, so one is created here even though the
    // ordinary self-checkout path today does not create one up front (a
    // pre-existing gap; orderId stays optional for that path, unchanged).
    if (beneficiaryEmail && typeof beneficiaryEmail === 'string') {
      const payerSession = await getServerSession(authOptions)
      const payer = payerSession?.user as any
      if (!payer?.id) return NextResponse.json({ error: 'Sign in to pay for a friend.' }, { status: 401 })

      const beneficiary = await prisma.user.findUnique({
        where: { email: beneficiaryEmail.toLowerCase().trim() },
        select: { id: true },
      })
      if (!beneficiary) {
        return NextResponse.json({ error: 'No MyVow account found for that email.' }, { status: 404 })
      }

      const subtotal = items.reduce((sum: number, i: any) => sum + Number(i.price) * i.quantity, 0)
      const order = await prisma.order.create({
        data: {
          orderNumber: `ORD-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
          userId: beneficiary.id,
          paidByUserId: payer.id,
          subtotal,
          tax: 0,
          shipping: 0,
          total: subtotal,
          shippingAddress: 'To be confirmed with the recipient',
          billingAddress: 'To be confirmed with the payer',
          items: {
            create: items.map((i: any) => ({
              productId: i.productId,
              quantity: i.quantity,
              unitPrice: i.price,
              totalPrice: Number(i.price) * i.quantity,
            })),
          },
        },
      })
      orderId = order.id
    }

    const session = await createShopCheckout({ items, customerEmail: body.email ?? '', metadata: { orderId } })
    return NextResponse.json({ sessionId: session.id, url: session.url })
  }

  if (type === 'event') {
    const authSession = await getServerSession(authOptions)
    if (!authSession?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const user = authSession.user as any

    const { registrationId, successUrl, cancelUrl } = body
    if (!registrationId) return NextResponse.json({ error: 'Missing registrationId' }, { status: 400 })

    const registration = await prisma.eventRegistration.findUnique({
      where: { id: registrationId },
      include: { event: { select: { title: true } } },
    })
    if (!registration || registration.email !== user.email || registration.status !== 'pending_payment') {
      return NextResponse.json({ error: 'Registration not found or already settled' }, { status: 404 })
    }
    if (Number(registration.amountPaid) <= 0) {
      return NextResponse.json({ error: 'This registration has no charge to collect' }, { status: 400 })
    }

    const checkout = await createOneTimeCheckout({
      lineItemName: `${registration.event.title}${registration.ticketTier ? ` (${registration.ticketTier})` : ''}`,
      amount: Number(registration.amountPaid),
      customerEmail: registration.email,
      metadata: { type: 'event_ticket', registrationId: registration.id },
      successUrl: successUrl ?? `${DEFAULT_BASE_URL}/events?paid=1`,
      cancelUrl: cancelUrl ?? `${DEFAULT_BASE_URL}/events`,
    })
    return NextResponse.json({ url: checkout.url })
  }

  if (type === 'promotion') {
    const authSession = await getServerSession(authOptions)
    if (!authSession?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const user = authSession.user as any

    const { promotionRequestId, feeTier, successUrl, cancelUrl } = body
    if (!promotionRequestId || !isPromotionFeeTier(feeTier)) {
      return NextResponse.json({ error: 'Missing or invalid promotionRequestId/feeTier' }, { status: 400 })
    }

    const promotion = await prisma.promotionRequest.findUnique({ where: { id: promotionRequestId } })
    if (!promotion || promotion.userId !== user.id) {
      return NextResponse.json({ error: 'Promotion request not found' }, { status: 404 })
    }
    if (promotion.status !== 'APPROVED') {
      return NextResponse.json({ error: 'This listing has not been approved yet' }, { status: 409 })
    }

    const { amount, label } = feeTierFor(feeTier)
    const checkout = await createOneTimeCheckout({
      lineItemName: label,
      amount,
      customerEmail: authSession.user.email ?? undefined,
      metadata: { type: 'promotion_fee', promotionRequestId, feeTier },
      successUrl: successUrl ?? `${DEFAULT_BASE_URL}/events?promoted=1`,
      cancelUrl: cancelUrl ?? `${DEFAULT_BASE_URL}/events`,
    })
    return NextResponse.json({ url: checkout.url })
  }

  if (type === 'listing') {
    // Slice 25c: the listing fee for an approved PAID event or program. The
    // amount comes from the admin-set ListingFee and is frozen on the request
    // here; the webhook checks the charge against it. Nothing the member wrote
    // reaches Stripe: the line item is the registry label.
    const authSession = await getServerSession(authOptions)
    if (!authSession?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const user = authSession.user as any

    const { promotionRequestId, successUrl, cancelUrl } = body
    if (typeof promotionRequestId !== 'string' || !promotionRequestId) {
      return NextResponse.json({ error: 'Missing promotionRequestId' }, { status: 400 })
    }
    const promotion = await prisma.promotionRequest.findFirst({
      where: { id: promotionRequestId, userId: user.id, entityType: { in: ['EVENT', 'PROGRAM'] } },
    })
    if (!promotion) return NextResponse.json({ error: 'Listing not found' }, { status: 404 })
    if (promotion.status !== 'APPROVED') {
      return NextResponse.json({ error: 'This listing is not awaiting a listing fee' }, { status: 409 })
    }
    if (!(await isPaidListing(promotion.entityType, promotion.entityId))) {
      return NextResponse.json({ error: 'Free listings have no listing fee' }, { status: 409 })
    }
    const fee = await activeListingFee(promotion.entityType)
    if (!fee) {
      return NextResponse.json(
        { error: 'Listing fees for paid listings are not available yet. Please try again later.' },
        { status: 409 }
      )
    }
    const gate = await requireContactDetails(user.id)
    if (gate) return gate

    await prisma.promotionRequest.update({
      where: { id: promotion.id },
      data: { listingFeeCents: fee.priceCents, listingFeeCurrency: fee.currency },
    })
    const spec = specFor('listing_fee')
    const back = promotion.entityType === 'EVENT' ? '/events' : '/programs'
    const checkout = await createOneTimeCheckout({
      lineItemName: spec.label,
      amount: fee.priceCents / 100,
      customerEmail: authSession.user.email ?? undefined,
      metadata: { type: spec.metadataType, promotionRequestId: promotion.id },
      successUrl: successUrl ?? `${DEFAULT_BASE_URL}${back}?listed=1`,
      cancelUrl: cancelUrl ?? `${DEFAULT_BASE_URL}${back}`,
    })
    return NextResponse.json({ url: checkout.url })
  }

  return NextResponse.json({ error: 'Invalid checkout type' }, { status: 400 })
}

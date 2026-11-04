import { NextRequest, NextResponse } from 'next/server'
import { rateLimitIp } from '@/lib/security/client-ip'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { createOneTimeCheckout } from '@/lib/stripe'
import { rateLimit } from '@/lib/rate-limit'
import { activeBoostPrice, isBoostPlacement } from '@/lib/pricing/boost-pricing'
import { liveShopStripe, parseCartItems, startShopCheckout } from '@/lib/shop/orders'
import { CourseBuilderError } from '@/lib/course-builder/errors'
import { findUserIdByEmail } from '@/lib/identity'
import { activeListingFee, isPaidListing } from '@/lib/listings/listings'
import { specFor } from '@/lib/escrow/payment-kinds'
import { requireContactDetails } from '@/lib/contact-details-guard'

const DEFAULT_BASE_URL = process.env.NEXT_PUBLIC_APP_URL ?? process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000'

export async function POST(request: NextRequest) {
  const ip = rateLimitIp(request.headers)
  const { success } = rateLimit({ key: `checkout:${ip}`, limit: 10, windowMs: 60_000 })
  if (!success) return NextResponse.json({ error: 'Too many requests' }, { status: 429 })

  const body = await request.json()
  const { type } = body

  if (type === 'shop') {
    // Slice 23 (Model A). Every price is read from the database: the browser
    // sends product ids and quantities only, and any price it sends is
    // ignored. Before this, Stripe was charged whatever price the browser
    // sent. The Order is always created before the charge.
    const { beneficiaryEmail } = body
    const authSession = await getServerSession(authOptions)
    const signedInId = (authSession?.user as { id?: unknown } | undefined)?.id
    const signedIn = typeof signedInId === 'string' && signedInId ? signedInId : null

    let ownerUserId = signedIn
    let paidByUserId: string | null = null
    // Pay-for-a-friend (Slice 5 item 6): the caller pays, the friend owns the order.
    if (beneficiaryEmail && typeof beneficiaryEmail === 'string') {
      if (!signedIn) return NextResponse.json({ error: 'Sign in to pay for a friend.' }, { status: 401 })
      const beneficiary = await findUserIdByEmail(beneficiaryEmail.toLowerCase().trim())
      if (!beneficiary) {
        return NextResponse.json({ error: 'No MyVow account found for that email.' }, { status: 404 })
      }
      ownerUserId = beneficiary
      paidByUserId = signedIn
    }

    const safePath = (value: unknown, fallback: string) =>
      typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') && value.length < 300 ? value : fallback

    try {
      const items = parseCartItems(body.items)
      const { url, orderId } = await startShopCheckout(
        {
          items,
          ownerUserId,
          paidByUserId,
          customerEmail: typeof body.email === 'string' && body.email ? body.email : (authSession?.user?.email ?? null),
          guestEmail: typeof body.email === 'string' ? body.email : null,
          baseUrl: DEFAULT_BASE_URL.replace(/\/+$/, ''),
          successPath: safePath(body.successPath, '/shop/confirmation'),
          cancelPath: safePath(body.cancelPath, '/shop/cart'),
        },
        await liveShopStripe()
      )
      return NextResponse.json({ url, orderId })
    } catch (err) {
      if (err instanceof CourseBuilderError) return NextResponse.json({ error: err.message }, { status: err.status })
      console.error('[checkout] shop checkout failed', err instanceof Error ? err.name : typeof err)
      return NextResponse.json({ error: 'Checkout could not start. Please try again.' }, { status: 500 })
    }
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

    const { promotionRequestId, placement, successUrl, cancelUrl } = body
    if (!promotionRequestId || !isBoostPlacement(placement)) {
      return NextResponse.json({ error: 'Missing or invalid promotionRequestId/placement' }, { status: 400 })
    }

    const promotion = await prisma.promotionRequest.findUnique({ where: { id: promotionRequestId } })
    if (!promotion || promotion.userId !== user.id) {
      return NextResponse.json({ error: 'Promotion request not found' }, { status: 404 })
    }
    if (promotion.status !== 'APPROVED') {
      return NextResponse.json({ error: 'This listing has not been approved yet' }, { status: 409 })
    }

    // Spec 6.4: the admin-set price for this content type and placement --
    // the same BoostPricing table the wallet rail reads. No active price, no
    // boost: nothing is sold at a price no admin set.
    const price = await activeBoostPrice(promotion.entityType, placement)
    if (!price) {
      return NextResponse.json({ error: 'That placement is not offered for this listing.' }, { status: 409 })
    }
    // Frozen onto the request now, so a later admin price change never
    // rewrites what this boost cost. The session metadata carries the same
    // values, so the webhook grants exactly what THIS session charged even if
    // the member started more than one checkout.
    await prisma.promotionRequest.update({
      where: { id: promotion.id },
      data: { placement: price.placement, amountCents: price.priceCents, boostDays: price.durationDays },
    })
    const checkout = await createOneTimeCheckout({
      // Never the listing's own title: a title on a card statement is a disclosure.
      lineItemName: specFor('promotion_fee').label,
      amount: price.priceCents / 100,
      customerEmail: authSession.user.email ?? undefined,
      metadata: {
        type: 'promotion_fee',
        promotionRequestId,
        placement: price.placement,
        amountCents: String(price.priceCents),
        boostDays: String(price.durationDays),
      },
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

import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { createShopCheckout, createOneTimeCheckout } from '@/lib/stripe'
import { rateLimit } from '@/lib/rate-limit'
import { feeTierFor, isPromotionFeeTier } from '@/lib/pricing/promotion-fees'

const DEFAULT_BASE_URL = process.env.NEXT_PUBLIC_APP_URL ?? process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000'

export async function POST(request: NextRequest) {
  const ip = request.headers.get('x-forwarded-for') ?? 'unknown'
  const { success } = rateLimit({ key: `checkout:${ip}`, limit: 10, windowMs: 60_000 })
  if (!success) return NextResponse.json({ error: 'Too many requests' }, { status: 429 })

  const body = await request.json()
  const { type } = body

  if (type === 'shop') {
    const { items, orderId } = body
    if (!items?.length) return NextResponse.json({ error: 'No items provided' }, { status: 400 })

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
      successUrl: successUrl ?? `${DEFAULT_BASE_URL}/client/dashboard/events?paid=1`,
      cancelUrl: cancelUrl ?? `${DEFAULT_BASE_URL}/client/dashboard/events`,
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
      successUrl: successUrl ?? `${DEFAULT_BASE_URL}/client/dashboard/events?promoted=1`,
      cancelUrl: cancelUrl ?? `${DEFAULT_BASE_URL}/client/dashboard/events`,
    })
    return NextResponse.json({ url: checkout.url })
  }

  return NextResponse.json({ error: 'Invalid checkout type' }, { status: 400 })
}

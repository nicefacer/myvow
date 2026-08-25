import { NextRequest, NextResponse } from 'next/server'
import { createShopCheckout } from '@/lib/stripe'
import { rateLimit } from '@/lib/rate-limit'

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

  return NextResponse.json({ error: 'Invalid checkout type' }, { status: 400 })
}

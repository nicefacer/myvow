import Stripe from 'stripe'

export const stripe = new Stripe(process.env.STRIPE_SECRET_KEY ?? '', {
  apiVersion: '2023-10-16',
  typescript: true,
})

export async function createShopCheckout({
  items,
  customerEmail,
  shippingAddress,
  metadata,
}: {
  items: { name: string; price: number; quantity: number; image?: string }[]
  customerEmail: string
  shippingAddress?: boolean
  metadata?: Record<string, string>
}) {
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000'

  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    customer_email: customerEmail,
    line_items: items.map((item) => ({
      price_data: {
        currency: 'usd',
        product_data: {
          name: item.name,
          ...(item.image ? { images: [item.image] } : {}),
        },
        unit_amount: Math.round(item.price * 100),
      },
      quantity: item.quantity,
    })),
    shipping_address_collection: shippingAddress ? { allowed_countries: ['US', 'CA', 'GB'] } : undefined,
    metadata: { ...metadata, type: 'shop' },
    success_url: `${baseUrl}/shop/order-confirmation?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${baseUrl}/shop/cart`,
  })

  return session
}

/**
 * A generic single-line-item, one-time Stripe checkout. Used by anything that
 * charges a flat real-money fee outside the shop cart -- event tickets and
 * promotion/listing fees today. Kept generic rather than duplicated per
 * feature so there is exactly one place real one-time charges are built.
 */
export async function createOneTimeCheckout({
  lineItemName,
  amount,
  customerEmail,
  metadata,
  successUrl,
  cancelUrl,
}: {
  lineItemName: string
  amount: number
  customerEmail?: string
  metadata: Record<string, string>
  successUrl: string
  cancelUrl: string
}) {
  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    customer_email: customerEmail || undefined,
    line_items: [
      {
        price_data: {
          currency: 'usd',
          product_data: { name: lineItemName },
          unit_amount: Math.round(amount * 100),
        },
        quantity: 1,
      },
    ],
    metadata,
    success_url: successUrl,
    cancel_url: cancelUrl,
  })

  return session
}

/**
 * Shop orders under Model A (Slice 23).
 *
 * Every amount is priced HERE, on the server, from the database. The browser
 * sends product ids and quantities only. This closes the defect where
 * POST /api/checkout charged whatever price the browser sent, so anyone could
 * pay one cent for anything.
 *
 * One cart, one Stripe charge, one Order -- always created before the charge
 * (the old ordinary path created none). Each line records its seller (NULL =
 * MyVow), its frozen product price and admin fee, so a cart that mixes MyVow's
 * goods with several sellers' products settles line by line.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type Stripe from 'stripe'
import { prisma } from '@/lib/prisma'
import { CourseBuilderError as HttpError } from '@/lib/course-builder/errors'
import { specFor } from '@/lib/escrow/payment-kinds'
import { quote, toCents, processingRate, type Quote, type QuoteLine, type ShopFee } from './pricing'
import { creditSales } from './ledger'
import { SHIPPING_TAX_CODE, taxCodeFor } from './tax-codes'

export const MAX_QUANTITY = 99
export const MAX_LINES = 50

/** The Stripe calls this module makes, so tests can substitute them. */
export interface ShopStripe {
  createCheckoutSession(params: Stripe.Checkout.SessionCreateParams): Promise<{ id: string; url: string | null }>
}

export async function liveShopStripe(): Promise<ShopStripe> {
  const { stripe } = await import('@/lib/stripe')
  return { createCheckoutSession: (p) => stripe.checkout.sessions.create(p) }
}

export function stripeTaxEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  // On by default (owner decision 2026-10-14); STRIPE_TAX_ENABLED=false turns it off.
  return env.STRIPE_TAX_ENABLED !== 'false'
}

/** The admin fee in force now, or null when an admin has not set one. */
export async function activeShopFee(): Promise<ShopFee | null> {
  const row = await prisma.shopFeeSetting.findFirst({
    where: { retiredAt: null, effectiveFrom: { lte: new Date() } },
    orderBy: { effectiveFrom: 'desc' },
    select: { kind: true, amount: true },
  })
  return row ?? null
}

export type CartItem = { productId: string; quantity: number }

/** Validates the shape of what the browser sent. Prices in it, if any, are ignored. */
export function parseCartItems(raw: unknown): CartItem[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new HttpError(400, 'Your cart is empty.')
  if (raw.length > MAX_LINES) throw new HttpError(400, 'Too many items in one order.')
  const merged = new Map<string, number>()
  for (const item of raw) {
    const productId = (item as { productId?: unknown })?.productId
    const quantity = (item as { quantity?: unknown })?.quantity
    if (typeof productId !== 'string' || !productId || productId.length > 64) throw new HttpError(400, 'A cart item is not valid.')
    if (!Number.isInteger(quantity) || (quantity as number) < 1 || (quantity as number) > MAX_QUANTITY) {
      throw new HttpError(400, `Quantities must be between 1 and ${MAX_QUANTITY}.`)
    }
    merged.set(productId, (merged.get(productId) ?? 0) + (quantity as number))
  }
  return [...merged.entries()].map(([productId, quantity]) => ({ productId, quantity: Math.min(quantity, MAX_QUANTITY) }))
}

export type PricedCart = {
  quote: Quote
  products: { id: string; name: string; isPhysical: boolean; sellerUserId: string | null; taxCode: string | null }[]
  hasDigital: boolean
  hasPhysical: boolean
}

/** Prices a cart from the database. Unknown or unpublished products are refused. */
export async function priceCart(items: CartItem[], env: NodeJS.ProcessEnv = process.env): Promise<PricedCart> {
  const rows = await prisma.product.findMany({
    where: { id: { in: items.map((i) => i.productId) }, status: 'PUBLISHED' },
    select: { id: true, name: true, price: true, salePrice: true, isPhysical: true, inventory: true, shippingCents: true, sellerUserId: true, taxCode: true },
  })
  const byId = new Map(rows.map((r) => [r.id, r]))
  const lines: QuoteLine[] = []
  for (const item of items) {
    const p = byId.get(item.productId)
    if (!p) throw new HttpError(409, 'An item in your cart is no longer available. Remove it and try again.')
    if (p.isPhysical && p.inventory < item.quantity) {
      throw new HttpError(409, `Only ${Math.max(0, p.inventory)} of "${p.name}" left in stock.`)
    }
    // A sale price, when set, is the price.
    const unitPriceCents = toCents(p.salePrice ?? p.price)
    if (unitPriceCents <= 0) throw new HttpError(409, `"${p.name}" has no price yet.`)
    lines.push({
      productId: p.id,
      sellerUserId: p.sellerUserId,
      unitPriceCents,
      quantity: item.quantity,
      shippingPerUnitCents: p.isPhysical ? (p.shippingCents ?? 0) : 0,
    })
  }
  const fee = await activeShopFee()
  return {
    quote: quote(lines, fee, processingRate(env)),
    products: rows.map((r) => ({ id: r.id, name: r.name, isPhysical: r.isPhysical, sellerUserId: r.sellerUserId, taxCode: r.taxCode })),
    hasDigital: rows.some((r) => !r.isPhysical),
    hasPhysical: rows.some((r) => r.isPhysical),
  }
}

function orderNumber(): string {
  return `ORD-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`
}

const dollars = (cents: number) => cents / 100

export type StartShopCheckoutInput = {
  items: CartItem[]
  /** Who the order belongs to (the friend, on pay-for-a-friend). Null for a guest. */
  ownerUserId: string | null
  /** Set only when someone other than the owner pays. */
  paidByUserId: string | null
  customerEmail: string | null
  guestEmail: string | null
  baseUrl: string
  successPath: string
  cancelPath: string
}

/**
 * Creates the Order (PENDING) with server-priced lines, then the Stripe
 * session for exactly that total. A Stripe failure cancels the order rather
 * than leaving a PENDING row that looks like a checkout in progress.
 */
export async function startShopCheckout(
  input: StartShopCheckoutInput,
  stripeApi: ShopStripe,
  env: NodeJS.ProcessEnv = process.env
): Promise<{ orderId: string; url: string; quote: Quote }> {
  const cart = await priceCart(input.items, env)
  if (cart.hasDigital && !input.ownerUserId) {
    // A digital file is delivered to an account; a guest has nowhere to receive it.
    throw new HttpError(401, 'Sign in to buy digital products.')
  }
  const q = cart.quote
  const byProduct = new Map(cart.products.map((p) => [p.id, p]))

  const order = await prisma.order.create({
    data: {
      orderNumber: orderNumber(),
      userId: input.ownerUserId,
      paidByUserId: input.paidByUserId,
      guestEmail: input.ownerUserId ? null : input.guestEmail,
      subtotal: dollars(q.productsCents),
      tax: 0,
      shipping: dollars(q.shippingCents),
      total: dollars(q.totalCents),
      productsCents: q.productsCents,
      shippingCents: q.shippingCents,
      adminFeeCents: q.adminFeeCents,
      processingFeeCents: q.processingFeeCents,
      totalCents: q.totalCents,
      // Collected by Stripe at checkout for physical goods.
      shippingAddress: cart.hasPhysical ? 'Collected at checkout' : 'Digital delivery',
      billingAddress: 'Collected at checkout',
      items: {
        create: q.lines.map((l) => ({
          productId: l.productId,
          quantity: l.quantity,
          unitPrice: dollars(l.unitPriceCents),
          totalPrice: dollars(l.productCents),
          sellerUserId: l.sellerUserId,
          unitPriceCents: l.unitPriceCents,
          adminFeeCents: l.adminFeeCents,
          shippingCents: l.shippingCents,
        })),
      },
    },
    select: { id: true, items: { select: { id: true, productId: true } } },
  })
  const itemIdFor = new Map(order.items.map((i) => [i.productId, i.id]))

  const tax = stripeTaxEnabled(env)
  const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = q.lines.map((l) => {
    const product = byProduct.get(l.productId)
    return {
      price_data: {
        currency: 'usd',
        product_data: {
          name: product?.name ?? 'MyVow item',
          // Ties Stripe's per-line tax back to our order line at payment.
          metadata: { orderItemId: itemIdFor.get(l.productId) ?? '' },
          // Stripe Tax rates a product by its category; many US states tax
          // digital goods, each by its own rules.
          ...(tax ? { tax_code: taxCodeFor({ isPhysical: product?.isPhysical ?? false, taxCode: product?.taxCode ?? null }) } : {}),
        },
        unit_amount: l.unitPriceCents,
        // Tax is added on top of the price, never taken out of it.
        ...(tax ? { tax_behavior: 'exclusive' as const } : {}),
      },
      quantity: l.quantity,
    }
  })
  if (q.shippingCents > 0) {
    lineItems.push({
      price_data: {
        currency: 'usd',
        product_data: { name: 'Shipping', ...(tax ? { tax_code: SHIPPING_TAX_CODE } : {}) },
        unit_amount: q.shippingCents,
        ...(tax ? { tax_behavior: 'exclusive' as const } : {}),
      },
      quantity: 1,
    })
  }
  if (q.transactionFeesCents > 0) {
    // No product tax code: whether a marketplace's fee is part of the taxable
    // sale differs by state, so Stripe applies the account's preset code.
    // An accountant should confirm that preset (see the Slice 23 spec).
    lineItems.push({
      price_data: {
        currency: 'usd',
        product_data: { name: 'Transaction fees' },
        unit_amount: q.transactionFeesCents,
        ...(tax ? { tax_behavior: 'exclusive' as const } : {}),
      },
      quantity: 1,
    })
  }

  const spec = specFor('shop_order')
  try {
    const session = await stripeApi.createCheckoutSession({
      mode: 'payment',
      ...(input.customerEmail ? { customer_email: input.customerEmail } : {}),
      line_items: lineItems,
      ...(tax ? { automatic_tax: { enabled: true } } : {}),
      ...(cart.hasPhysical ? { shipping_address_collection: { allowed_countries: ['US', 'CA', 'GB'] } } : {}),
      payment_intent_data: { statement_descriptor_suffix: spec.statementSuffix, metadata: { type: spec.metadataType, orderId: order.id } },
      metadata: { type: spec.metadataType, orderId: order.id },
      success_url: `${input.baseUrl}${input.successPath}${input.successPath.includes('?') ? '&' : '?'}order=${order.id}`,
      cancel_url: `${input.baseUrl}${input.cancelPath}`,
    })
    if (!session.url) throw new Error('Stripe returned a checkout session with no URL')
    await prisma.order.update({ where: { id: order.id }, data: { stripeCheckoutSessionId: session.id } })
    return { orderId: order.id, url: session.url, quote: q }
  } catch (err) {
    await prisma.order.updateMany({ where: { id: order.id, paymentStatus: 'PENDING' }, data: { paymentStatus: 'FAILED' } })
    throw err
  }
}

type PaidSession = Pick<
  Stripe.Checkout.Session,
  'id' | 'metadata' | 'amount_total' | 'amount_subtotal' | 'currency' | 'payment_status' | 'payment_intent' | 'total_details'
> & { shipping_details?: Stripe.Checkout.Session.ShippingDetails | null }

/** The shipping address Stripe collected, as one readable line for the admin. */
function shippingText(details: Stripe.Checkout.Session.ShippingDetails | null | undefined): string | null {
  const a = details?.address
  if (!a) return null
  return [details?.name, a.line1, a.line2, [a.city, a.state, a.postal_code].filter(Boolean).join(' '), a.country]
    .filter((part) => part && String(part).trim())
    .join(', ')
    .slice(0, 1000)
}

/**
 * The shop_order webhook. Idempotent (a redelivered event changes nothing)
 * and amount-checked: a session whose pre-tax amount is not exactly the
 * order's server-priced total is not a payment for this order.
 *
 * Returns the order id when this delivery is the one that marked it PAID, so
 * the caller can settle seller earnings exactly once.
 */
/** Stripe's tax per checkout line, tied to our order lines by metadata. */
export type LineTaxReader = (checkoutSessionId: string) => Promise<{ orderItemId: string; taxCents: number }[]>

export const liveLineTaxes: LineTaxReader = async (checkoutSessionId) => {
  const { stripe } = await import('@/lib/stripe')
  const lines = await stripe.checkout.sessions.listLineItems(checkoutSessionId, { limit: 100, expand: ['data.price.product'] })
  return lines.data
    .map((line) => {
      const product = line.price?.product
      const orderItemId = product && typeof product === 'object' && !('deleted' in product && product.deleted) ? product.metadata?.orderItemId : undefined
      return { orderItemId: orderItemId ?? '', taxCents: line.amount_tax ?? 0 }
    })
    .filter((l) => l.orderItemId)
}

export async function markShopOrderPaid(
  session: PaidSession,
  now: Date = new Date(),
  lineTaxes: LineTaxReader = liveLineTaxes
): Promise<{ paidOrderId: string | null }> {
  const orderId = session.metadata?.orderId
  if (!orderId || session.payment_status !== 'paid') return { paidOrderId: null }
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { id: true, totalCents: true, stripeCheckoutSessionId: true, items: { select: { productId: true, quantity: true } } },
  })
  if (!order) return { paidOrderId: null }
  if (order.totalCents == null) {
    console.error('[shop] order was not priced by the server; refusing to mark it paid', { orderId })
    return { paidOrderId: null }
  }
  if (order.stripeCheckoutSessionId && order.stripeCheckoutSessionId !== session.id) {
    console.error('[shop] session does not belong to order', { orderId })
    return { paidOrderId: null }
  }
  const taxCents = session.total_details?.amount_tax ?? 0
  const subtotal = session.amount_subtotal ?? session.amount_total
  if (subtotal !== order.totalCents || session.amount_total !== order.totalCents + taxCents || (session.currency ?? '').toLowerCase() !== 'usd') {
    console.error('[shop] paid amount does not match order', { orderId })
    return { paidOrderId: null }
  }

  const paymentIntentId = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id ?? null
  const res = await prisma.order.updateMany({
    where: { id: order.id, paymentStatus: 'PENDING' },
    data: {
      paymentStatus: 'PAID',
      paidAt: now,
      taxCents,
      tax: taxCents / 100,
      total: (order.totalCents + taxCents) / 100,
      transactionId: paymentIntentId,
      stripeCheckoutSessionId: session.id,
      // Physical goods: keep the address Stripe collected, for the admin who ships.
      ...(shippingText(session.shipping_details) ? { shippingAddress: shippingText(session.shipping_details) as string } : {}),
    },
  })
  if (res.count === 0) return { paidOrderId: null }

  // Record the tax on each product line, so a refund can return the tax on
  // what is refunded. Best-effort: the payment is already recorded, and a line
  // whose tax could not be read simply refunds without it.
  if (taxCents > 0) {
    try {
      for (const line of await lineTaxes(session.id)) {
        await prisma.orderItem.updateMany({ where: { id: line.orderItemId, orderId: order.id }, data: { taxCents: line.taxCents } })
      }
    } catch {
      console.error('[shop] could not read per-line tax from Stripe', { orderId })
    }
  }

  // Physical stock leaves the shelf once paid. Never below zero.
  for (const item of order.items) {
    await prisma.product.updateMany({
      where: { id: item.productId, isPhysical: true, inventory: { gte: item.quantity } },
      data: { inventory: { decrement: item.quantity } },
    })
  }
  // Owner decision: each seller sees the sale on their dashboard as soon as
  // payment settles -- the product price, nothing deducted.
  await creditSales(order.id, now)
  return { paidOrderId: order.id }
}

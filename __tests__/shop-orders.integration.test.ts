/**
 * @jest-environment node
 */

/**
 * The shop checkout under Model A (Slice 23) against a real database, Stripe
 * faked. Pins: prices come from the database (a tampered browser price changes
 * nothing -- the one-cent defect); an order is always created; lines record
 * their seller and frozen money; the webhook refuses a mismatched amount and is
 * idempotent; digital goods need an account. Run `npm run test:db:reset` first.
 */
export {}

const TEST_DB = 'myvow_test'
function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set; cannot derive the test database URL.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}
process.env.DATABASE_URL = testDatabaseUrl()

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const shop = require('@/lib/shop/orders') as typeof import('@/lib/shop/orders')
const pricing = require('@/lib/shop/pricing') as typeof import('@/lib/shop/pricing')
/* eslint-enable @typescript-eslint/no-require-imports */
const { parseCartItems, priceCart, startShopCheckout, markShopOrderPaid } = shop

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0
const RATE = pricing.DEFAULT_PROCESSING_RATE

async function makeUser() {
  n += 1
  return (
    await prisma.user.create({
      data: { email: `shop-${n}-${run}@example.test`, firstName: 'U', lastName: `N${n}`, role: 'MEMBER' },
      select: { id: true },
    })
  ).id
}
async function makeProduct(opts: { price: number; sellerUserId?: string | null; isPhysical?: boolean; status?: 'PUBLISHED' | 'DRAFT'; inventory?: number; shippingCents?: number; salePrice?: number }) {
  n += 1
  return prisma.product.create({
    data: {
      name: `Product ${n}`,
      slug: `shop-${n}-${run}`,
      description: 'd',
      category: 'Books',
      tags: '',
      images: '[]',
      price: opts.price,
      salePrice: opts.salePrice ?? null,
      status: opts.status ?? 'PUBLISHED',
      isPhysical: opts.isPhysical ?? false,
      inventory: opts.inventory ?? 0,
      shippingCents: opts.shippingCents ?? null,
      sellerUserId: opts.sellerUserId ?? null,
    },
    select: { id: true },
  })
}
function fakeStripe() {
  return { createCheckoutSession: jest.fn(async (_params: unknown) => ({ id: `cs_${run}_${++n}`, url: 'https://checkout.stripe.test/shop' })) }
}
function input(items: { productId: string; quantity: number }[], ownerUserId: string | null) {
  return {
    items,
    ownerUserId,
    paidByUserId: null,
    customerEmail: 'buyer@example.test',
    guestEmail: ownerUserId ? null : 'guest@example.test',
    baseUrl: 'https://myvow.test',
    successPath: '/shop/confirmation',
    cancelPath: '/shop/cart',
  }
}
async function paidSession(orderId: string, over: Record<string, unknown> = {}) {
  const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } })
  return {
    id: order.stripeCheckoutSessionId!,
    metadata: { type: 'shop', orderId },
    amount_subtotal: order.totalCents,
    amount_total: order.totalCents,
    total_details: { amount_tax: 0 },
    currency: 'usd',
    payment_status: 'paid',
    payment_intent: `pi_${orderId}`,
    ...over,
  } as never
}

// The admin fee is global; this suite sets one and restores the table after.
let feeIdsBefore: string[] = []
beforeAll(async () => {
  const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (current_database !== TEST_DB) throw new Error(`Refusing to run against ${current_database}`)
  feeIdsBefore = (await prisma.shopFeeSetting.findMany({ where: { retiredAt: null }, select: { id: true } })).map((r) => r.id)
  await prisma.shopFeeSetting.updateMany({ where: { retiredAt: null }, data: { retiredAt: new Date() } })
  await prisma.shopFeeSetting.create({ data: { kind: 'PERCENT', amount: 1_000, effectiveFrom: new Date(Date.now() - 1000) } })
})

afterAll(async () => {
  await prisma.shopFeeSetting.deleteMany({ where: { id: { notIn: feeIdsBefore }, retiredAt: null } })
  await prisma.shopFeeSetting.updateMany({ where: { id: { in: feeIdsBefore } }, data: { retiredAt: null } })
  await prisma.$disconnect()
})

describe('parseCartItems', () => {
  it('keeps ids and quantities, merges duplicates, and ignores any price sent', () => {
    expect(parseCartItems([{ productId: 'a', quantity: 1, price: 0.01 }, { productId: 'a', quantity: 2 }])).toEqual([{ productId: 'a', quantity: 3 }])
  })
  it('refuses junk', () => {
    for (const bad of [[], 'x', [{ productId: 'a', quantity: 0 }], [{ productId: 'a', quantity: 1.5 }], [{ quantity: 1 }]]) {
      expect(() => parseCartItems(bad)).toThrow()
    }
  })
})

describe('priceCart', () => {
  it('prices from the database, sale price first, and refuses unpublished products', async () => {
    const a = await makeProduct({ price: 20, salePrice: 15 })
    const draft = await makeProduct({ price: 20, status: 'DRAFT' })
    const priced = await priceCart([{ productId: a.id, quantity: 1 }])
    expect(priced.quote.lines[0].unitPriceCents).toBe(1_500)
    await expect(priceCart([{ productId: draft.id, quantity: 1 }])).rejects.toMatchObject({ status: 409 })
  })

  it('refuses more physical stock than exists', async () => {
    const p = await makeProduct({ price: 10, isPhysical: true, inventory: 1 })
    await expect(priceCart([{ productId: p.id, quantity: 2 }])).rejects.toMatchObject({ status: 409 })
  })
})

describe('startShopCheckout', () => {
  it('REGRESSION: charges the database price, never the browser price, and always creates the order', async () => {
    const buyer = await makeUser()
    const seller = await makeUser()
    const digital = await makeProduct({ price: 20, sellerUserId: seller })
    const stripe = fakeStripe()
    const { orderId } = await startShopCheckout(input(parseCartItems([{ productId: digital.id, quantity: 2, price: 0.01 }]), buyer), stripe)

    const params = stripe.createCheckoutSession.mock.calls[0][0] as { line_items: { price_data: { unit_amount: number; product_data: { name: string } }; quantity: number }[] }
    const productLine = params.line_items[0]
    expect(productLine.price_data.unit_amount).toBe(2_000)
    expect(productLine.quantity).toBe(2)
    const feesLine = params.line_items.find((l) => l.price_data.product_data.name === 'Transaction fees')!
    const expected = pricing.quote([{ productId: digital.id, sellerUserId: seller, unitPriceCents: 2_000, quantity: 2, shippingPerUnitCents: 0 }], { kind: 'PERCENT', amount: 1_000 }, RATE)
    expect(feesLine.price_data.unit_amount).toBe(expected.transactionFeesCents)

    const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true } })
    expect(order).toMatchObject({ userId: buyer, paymentStatus: 'PENDING', productsCents: 4_000, adminFeeCents: 400, totalCents: expected.totalCents })
    expect(order.items[0]).toMatchObject({ sellerUserId: seller, unitPriceCents: 2_000, quantity: 2, adminFeeCents: 400 })
  })

  it('a mixed cart settles line by line: MyVow goods carry no seller, with shipping', async () => {
    const buyer = await makeUser()
    const seller = await makeUser()
    const ministry = await makeProduct({ price: 30, isPhysical: true, inventory: 5, shippingCents: 500 })
    const sellers = await makeProduct({ price: 10, sellerUserId: seller })
    const stripe = fakeStripe()
    const { orderId } = await startShopCheckout(input([{ productId: ministry.id, quantity: 1 }, { productId: sellers.id, quantity: 1 }], buyer), stripe)
    const items = await prisma.orderItem.findMany({ where: { orderId }, orderBy: { unitPriceCents: 'desc' } })
    expect(items.map((i) => [i.sellerUserId, i.unitPriceCents, i.shippingCents])).toEqual([
      [null, 3_000, 500],
      [seller, 1_000, 0],
    ])
    const params = stripe.createCheckoutSession.mock.calls[0][0] as { shipping_address_collection?: unknown }
    expect(params.shipping_address_collection).toBeDefined()
  })

  it('REGRESSION: a guest cannot buy a digital product', async () => {
    const p = await makeProduct({ price: 10 })
    await expect(startShopCheckout(input([{ productId: p.id, quantity: 1 }], null), fakeStripe())).rejects.toMatchObject({ status: 401 })
  })

  it('a Stripe failure marks the order FAILED rather than leaving it pending', async () => {
    const buyer = await makeUser()
    const p = await makeProduct({ price: 10 })
    const stripe = { createCheckoutSession: jest.fn(async () => { throw new Error('down') }) }
    await expect(startShopCheckout(input([{ productId: p.id, quantity: 1 }], buyer), stripe)).rejects.toThrow('down')
    const order = await prisma.order.findFirstOrThrow({ where: { userId: buyer } })
    expect(order.paymentStatus).toBe('FAILED')
  })
})

describe('markShopOrderPaid', () => {
  it('marks PAID once, records tax on top, and takes physical stock off the shelf', async () => {
    const buyer = await makeUser()
    const p = await makeProduct({ price: 30, isPhysical: true, inventory: 5, shippingCents: 500 })
    const { orderId } = await startShopCheckout(input([{ productId: p.id, quantity: 2 }], buyer), fakeStripe())
    const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } })
    const session = await paidSession(orderId, { amount_total: order.totalCents! + 480, total_details: { amount_tax: 480 } })
    // Tax was charged, so per-line tax is read -- from a stub here, never live Stripe.
    const noLineTax = async () => []
    expect(await markShopOrderPaid(session, new Date(), noLineTax)).toEqual({ paidOrderId: orderId })
    expect(await markShopOrderPaid(session, new Date(), noLineTax)).toEqual({ paidOrderId: null })
    const paid = await prisma.order.findUniqueOrThrow({ where: { id: orderId } })
    expect(paid).toMatchObject({ paymentStatus: 'PAID', taxCents: 480 })
    expect((await prisma.product.findUniqueOrThrow({ where: { id: p.id } })).inventory).toBe(3)
  })

  it('REGRESSION: a session whose amount does not match the order marks nothing paid', async () => {
    const buyer = await makeUser()
    const p = await makeProduct({ price: 30 })
    const { orderId } = await startShopCheckout(input([{ productId: p.id, quantity: 1 }], buyer), fakeStripe())
    expect(await markShopOrderPaid(await paidSession(orderId, { amount_subtotal: 1, amount_total: 1 }))).toEqual({ paidOrderId: null })
    expect(await markShopOrderPaid(await paidSession(orderId, { id: 'cs_someone_else' }))).toEqual({ paidOrderId: null })
    expect((await prisma.order.findUniqueOrThrow({ where: { id: orderId } })).paymentStatus).toBe('PENDING')
  })

  it('REGRESSION: an order the server never priced cannot be marked paid by id alone', async () => {
    n += 1
    const legacy = await prisma.order.create({
      data: { orderNumber: `LEG-${run}-${n}`, subtotal: 1, tax: 0, shipping: 0, total: 1, shippingAddress: 'x', billingAddress: 'x' },
      select: { id: true },
    })
    const res = await markShopOrderPaid({ id: 'cs_x', metadata: { orderId: legacy.id }, amount_total: 100, amount_subtotal: 100, currency: 'usd', payment_status: 'paid', payment_intent: 'pi', total_details: null } as never)
    expect(res).toEqual({ paidOrderId: null })
  })
})

describe('POST /api/shop/quote', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const quoteRoute = require('@/app/api/shop/quote/route') as typeof import('@/app/api/shop/quote/route')
  /* eslint-enable @typescript-eslint/no-require-imports */
  const post = (body: unknown) =>
    new Request('http://localhost/api/shop/quote', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.3.${n}.1` },
      body: JSON.stringify(body),
    })

  it('REGRESSION: the cart sees exactly what checkout will charge, whatever price the browser sends', async () => {
    const p = await makeProduct({ price: 20 })
    const res = await quoteRoute.POST(post({ items: [{ productId: p.id, quantity: 2, price: 0.01 }] }))
    expect(res.status).toBe(200)
    const body = (await res.json()) as { products: number; adminFee: number; transactionFees: number; total: number; needsSignIn: boolean }
    const expected = pricing.quote([{ productId: p.id, sellerUserId: null, unitPriceCents: 2_000, quantity: 2, shippingPerUnitCents: 0 }], { kind: 'PERCENT', amount: 1_000 }, RATE)
    expect(body.products).toBe(40)
    expect(body.adminFee).toBe(4)
    expect(body.transactionFees).toBe(expected.transactionFeesCents / 100)
    expect(body.total).toBe(expected.totalCents / 100)
    expect(body.needsSignIn).toBe(true)
  })

  it('an unavailable product is a clear refusal, not a price', async () => {
    const draft = await makeProduct({ price: 20, status: 'DRAFT' })
    expect((await quoteRoute.POST(post({ items: [{ productId: draft.id, quantity: 1 }] }))).status).toBe(409)
  })
})

describe('Stripe Tax', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const taxCodes = require('@/lib/shop/tax-codes') as typeof import('@/lib/shop/tax-codes')
  /* eslint-enable @typescript-eslint/no-require-imports */
  const taxEnv = { ...process.env, STRIPE_TAX_ENABLED: 'true' } as NodeJS.ProcessEnv

  it('sends each line its tax category, shipping as shipping, and tags lines to our order items', async () => {
    const buyer = await makeUser()
    const book = await makeProduct({ price: 12 })
    await prisma.product.update({ where: { id: book.id }, data: { taxCode: 'txcd_10302000' } })
    const mug = await makeProduct({ price: 10, isPhysical: true, inventory: 5, shippingCents: 300 })
    const stripe = fakeStripe()
    const { orderId } = await startShopCheckout(input([{ productId: book.id, quantity: 1 }, { productId: mug.id, quantity: 1 }], buyer), stripe, taxEnv)
    const params = stripe.createCheckoutSession.mock.calls[0][0] as {
      automatic_tax: unknown
      line_items: { price_data: { tax_behavior?: string; product_data: { name: string; tax_code?: string; metadata?: { orderItemId: string } } } }[]
    }
    expect(params.automatic_tax).toEqual({ enabled: true })
    const codes = params.line_items.map((l) => l.price_data.product_data.tax_code)
    expect(codes).toEqual(['txcd_10302000', 'txcd_99999999', 'txcd_92010001', undefined])
    expect(params.line_items.every((l) => l.price_data.tax_behavior === 'exclusive')).toBe(true)
    const items = await prisma.orderItem.findMany({ where: { orderId } })
    const tagged = params.line_items.slice(0, 2).map((l) => l.price_data.product_data.metadata!.orderItemId).sort()
    expect(tagged).toEqual(items.map((i) => i.id).sort())
  })

  it('records the tax Stripe charged on each line', async () => {
    const buyer = await makeUser()
    const p = await makeProduct({ price: 20 })
    const { orderId } = await startShopCheckout(input([{ productId: p.id, quantity: 1 }], buyer), fakeStripe(), taxEnv)
    const [item] = await prisma.orderItem.findMany({ where: { orderId } })
    const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } })
    const reader = jest.fn(async () => [{ orderItemId: item.id, taxCents: 150 }])
    await markShopOrderPaid(
      { ...((await paidSession(orderId)) as object), amount_total: order.totalCents! + 190, total_details: { amount_tax: 190 } } as never,
      new Date(),
      reader
    )
    expect(reader).toHaveBeenCalledTimes(1)
    expect((await prisma.orderItem.findUniqueOrThrow({ where: { id: item.id } })).taxCents).toBe(150)
    expect((await prisma.order.findUniqueOrThrow({ where: { id: orderId } })).taxCents).toBe(190)
  })

  it('defaults a category from the file type, and never guesses a code', () => {
    expect(taxCodes.taxCodeForFileType('application/pdf')).toBe('txcd_10302000')
    expect(taxCodes.taxCodeForFileType('audio/mpeg')).toBe('txcd_10401100')
    expect(taxCodes.taxCodeForFileType('video/mp4')).toBe('txcd_10402100')
    expect(taxCodes.taxCodeForFileType('application/zip')).toBe('txcd_10000000')
    expect(taxCodes.taxCodeFor({ isPhysical: false, taxCode: 'txcd_bogus' })).toBe('txcd_10000000')
    expect(taxCodes.taxCodeFor({ isPhysical: true, taxCode: 'txcd_10302000' })).toBe('txcd_99999999')
  })
})

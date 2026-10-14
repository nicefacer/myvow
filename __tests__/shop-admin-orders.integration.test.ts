/**
 * @jest-environment node
 */

/**
 * Admin side of shop orders (Slice 23d) against a real database, Stripe faked.
 * Pins the owner's refund rule -- the product price only, fees kept -- and
 * that it is taken back from the right seller once; the order turns REFUNDED
 * only when every line is; logistics apply to paid physical orders only and
 * move forward; the address Stripe collected is kept; and the admin routes
 * refuse anyone else. Run `npm run test:db:reset` first.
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

const getServerSession = jest.fn()
jest.mock('next-auth', () => ({ getServerSession: (...a: unknown[]) => getServerSession(...a) }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))
jest.mock('@/lib/notifications/notify', () => ({ notify: jest.fn() }))

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const shop = require('@/lib/shop/orders') as typeof import('@/lib/shop/orders')
const admin = require('@/lib/shop/admin-orders') as typeof import('@/lib/shop/admin-orders')
const { sellerBalance } = require('@/lib/shop/ledger') as typeof import('@/lib/shop/ledger')
const ordersRoute = require('@/app/api/admin/shop/orders/route') as typeof import('@/app/api/admin/shop/orders/route')
const refundRoute = require('@/app/api/admin/shop/order-items/[itemId]/refund/route') as typeof import('@/app/api/admin/shop/order-items/[itemId]/refund/route')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0
const DAY = 86_400_000

async function makeUser(role: 'MEMBER' | 'COACH' | 'ADMIN' | 'STAFF' = 'MEMBER') {
  n += 1
  return (
    await prisma.user.create({
      data: { email: `shopa-${n}-${run}@example.test`, firstName: 'U', lastName: `N${n}`, role },
      select: { id: true },
    })
  ).id
}
async function makeProduct(opts: { sellerUserId?: string | null; price?: number; isPhysical?: boolean } = {}) {
  n += 1
  return prisma.product.create({
    data: {
      name: `P ${n}`,
      slug: `shopa-${n}-${run}`,
      description: 'd',
      category: 'Books',
      tags: '',
      images: '[]',
      price: opts.price ?? 20,
      status: 'PUBLISHED',
      sellerUserId: opts.sellerUserId ?? null,
      isPhysical: opts.isPhysical ?? false,
      inventory: opts.isPhysical ? 10 : 0,
      shippingCents: opts.isPhysical ? 500 : null,
    },
    select: { id: true },
  })
}
const stripeCheckout = () => ({ createCheckoutSession: jest.fn(async (_p: unknown) => ({ id: `cs_${run}_${++n}`, url: 'https://x.test' })) })
const refundStripe = () => ({ createRefund: jest.fn(async (_p: unknown, _k: string) => ({ id: `re_${run}_${++n}` })) })

async function paidOrder(buyer: string, items: { productId: string; quantity: number }[], shipping?: unknown) {
  const { orderId } = await shop.startShopCheckout(
    { items, ownerUserId: buyer, paidByUserId: null, customerEmail: null, guestEmail: null, baseUrl: 'https://x.test', successPath: '/s', cancelPath: '/c' },
    stripeCheckout()
  )
  const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } })
  await shop.markShopOrderPaid({
    id: order.stripeCheckoutSessionId,
    metadata: { orderId },
    amount_subtotal: order.totalCents,
    amount_total: order.totalCents,
    total_details: { amount_tax: 0 },
    currency: 'usd',
    payment_status: 'paid',
    payment_intent: `pi_${orderId}`,
    shipping_details: shipping ?? null,
  } as never)
  return orderId
}
const itemsOf = (orderId: string) => prisma.orderItem.findMany({ where: { orderId }, orderBy: { unitPriceCents: 'asc' } })

beforeAll(async () => {
  const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (current_database !== TEST_DB) throw new Error(`Refusing to run against ${current_database}`)
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('refunds', () => {
  it('REGRESSION: refunds the product price only, once, and takes it back from that seller', async () => {
    const buyer = await makeUser()
    const seller = await makeUser('COACH')
    const p = await makeProduct({ sellerUserId: seller, price: 20 })
    const orderId = await paidOrder(buyer, [{ productId: p.id, quantity: 2 }])
    const [item] = await itemsOf(orderId)
    const stripe = refundStripe()

    expect(await admin.refundLine(item.id, stripe)).toEqual({ refundedCents: 4_000, taxRefundedCents: 0, alreadyRefunded: false })
    const [params, key] = stripe.createRefund.mock.calls[0]
    // The product price, not the order total: transaction fees are kept.
    expect(params).toEqual({ payment_intent: `pi_${orderId}`, amount: 4_000 })
    expect(key).toBe(`shop-refund-${item.id}`)

    // A repeated refund does nothing.
    expect(await admin.refundLine(item.id, stripe)).toEqual({ refundedCents: 0, alreadyRefunded: true })
    expect(stripe.createRefund).toHaveBeenCalledTimes(1)

    // Inside the hold the debit cancels the pending sale, never dipping below zero.
    expect(await sellerBalance(seller)).toMatchObject({ availableCents: 0, pendingCents: 0, refundedCents: 4_000 })
    expect((await prisma.order.findUniqueOrThrow({ where: { id: orderId } })).paymentStatus).toBe('REFUNDED')
  })

  it('a mixed order stays PAID until every line is refunded', async () => {
    const buyer = await makeUser()
    const seller = await makeUser('COACH')
    const theirs = await makeProduct({ sellerUserId: seller, price: 10 })
    const ministry = await makeProduct({ price: 30 })
    const orderId = await paidOrder(buyer, [{ productId: theirs.id, quantity: 1 }, { productId: ministry.id, quantity: 1 }])
    const [cheap, dear] = await itemsOf(orderId)
    await admin.refundLine(cheap.id, refundStripe())
    expect((await prisma.order.findUniqueOrThrow({ where: { id: orderId } })).paymentStatus).toBe('PAID')
    await admin.refundLine(dear.id, refundStripe())
    expect((await prisma.order.findUniqueOrThrow({ where: { id: orderId } })).paymentStatus).toBe('REFUNDED')
    // MyVow's own line debits no seller.
    expect(await prisma.shopSellerLedgerEntry.count({ where: { orderItemId: dear.id } })).toBe(0)
  })

  it('a refund after the hold is debited at once', async () => {
    const buyer = await makeUser()
    const seller = await makeUser('COACH')
    const p = await makeProduct({ sellerUserId: seller, price: 15 })
    const orderId = await paidOrder(buyer, [{ productId: p.id, quantity: 1 }])
    const [item] = await itemsOf(orderId)
    const later = new Date(Date.now() + 10 * DAY)
    await admin.refundLine(item.id, refundStripe(), later)
    expect(await sellerBalance(seller, later)).toMatchObject({ availableCents: 0, refundedCents: 1_500 })
  })
})

describe('tax on refunds', () => {
  it('REGRESSION: returns the tax charged on the refunded line, never the fees or their tax', async () => {
    const buyer = await makeUser()
    const seller = await makeUser('COACH')
    const p = await makeProduct({ sellerUserId: seller, price: 20 })
    const orderId = await paidOrder(buyer, [{ productId: p.id, quantity: 1 }])
    const [item] = await itemsOf(orderId)
    await prisma.orderItem.update({ where: { id: item.id }, data: { taxCents: 140 } })
    const stripe = refundStripe()
    expect(await admin.refundLine(item.id, stripe)).toEqual({ refundedCents: 2_000, taxRefundedCents: 140, alreadyRefunded: false })
    expect(stripe.createRefund.mock.calls[0][0]).toEqual({ payment_intent: `pi_${orderId}`, amount: 2_140 })
    // The seller is debited the product price only -- they were never credited the tax.
    expect(await sellerBalance(seller)).toMatchObject({ refundedCents: 2_000 })
  })
})

describe('shipping and logistics', () => {
  it('keeps the address Stripe collected and walks the order forward', async () => {
    const buyer = await makeUser()
    const p = await makeProduct({ isPhysical: true, price: 25 })
    const orderId = await paidOrder(buyer, [{ productId: p.id, quantity: 1 }], {
      name: 'Ada Buyer',
      address: { line1: '1 Main St', line2: null, city: 'Austin', state: 'TX', postal_code: '78701', country: 'US' },
    })
    expect((await prisma.order.findUniqueOrThrow({ where: { id: orderId } })).shippingAddress).toBe('Ada Buyer, 1 Main St, Austin TX 78701, US')

    await expect(admin.updateFulfilment(orderId, { status: 'SHIPPED' })).rejects.toMatchObject({ status: 400 })
    await admin.updateFulfilment(orderId, { status: 'SHIPPED', carrier: 'UPS', trackingNumber: '1Z999' })
    const shipped = await prisma.order.findUniqueOrThrow({ where: { id: orderId } })
    expect(shipped).toMatchObject({ fulfillmentStatus: 'SHIPPED', carrier: 'UPS', trackingNumber: '1Z999' })
    expect(shipped.shippedDate).not.toBeNull()
    await expect(admin.updateFulfilment(orderId, { status: 'PENDING' })).rejects.toMatchObject({ status: 409 })
    await admin.updateFulfilment(orderId, { status: 'DELIVERED' })
  })

  it('REGRESSION: a digital-only order has nothing to ship', async () => {
    const buyer = await makeUser()
    const p = await makeProduct({ price: 9 })
    const orderId = await paidOrder(buyer, [{ productId: p.id, quantity: 1 }])
    await expect(admin.updateFulfilment(orderId, { status: 'SHIPPED', carrier: 'UPS' })).rejects.toMatchObject({ status: 409 })
  })
})

describe('admin routes', () => {
  it('REGRESSION: only an admin lists orders or refunds a line', async () => {
    const buyer = await makeUser()
    const p = await makeProduct({ price: 9 })
    const orderId = await paidOrder(buyer, [{ productId: p.id, quantity: 1 }])
    const [item] = await itemsOf(orderId)
    for (const role of ['STAFF', 'COACH', 'MEMBER'] as const) {
      getServerSession.mockResolvedValue({ user: { id: await makeUser(role) } })
      expect((await ordersRoute.GET()).status).toBe(403)
      expect((await refundRoute.POST(new Request('http://x', { method: 'POST' }), { params: Promise.resolve({ itemId: item.id }) })).status).toBe(403)
    }
    expect((await prisma.orderItem.findUniqueOrThrow({ where: { id: item.id } })).refundedAt).toBeNull()

    getServerSession.mockResolvedValue({ user: { id: await makeUser('ADMIN') } })
    const body = (await (await ordersRoute.GET()).json()) as { orders: { id: string; buyerName: string; items: { sellerName: string }[] }[] }
    const listed = body.orders.find((o) => o.id === orderId)!
    expect(listed.items[0].sellerName).toBe('MyVow')
    expect(listed.buyerName).toBeTruthy()
  })
})

describe('admin catalogue', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const productsRoute = require('@/app/api/admin/shop/products/route') as typeof import('@/app/api/admin/shop/products/route')
  /* eslint-enable @typescript-eslint/no-require-imports */

  it('lists every status and names the seller; refuses non-admins', async () => {
    const seller = await makeUser('COACH')
    n += 1
    const draft = await prisma.product.create({
      data: { name: `Draft ${n}`, slug: `shopa-d-${n}-${run}`, description: 'd', category: 'Books', tags: '', images: '[]', price: 5, status: 'DRAFT', sellerUserId: seller, isPhysical: false },
      select: { id: true },
    })
    getServerSession.mockResolvedValue({ user: { id: await makeUser('STAFF') } })
    expect((await productsRoute.GET()).status).toBe(403)
    getServerSession.mockResolvedValue({ user: { id: await makeUser('ADMIN') } })
    const body = (await (await productsRoute.GET()).json()) as { products: { id: string; status: string; sellerName: string; displayPrice: number }[] }
    const row = body.products.find((p) => p.id === draft.id)!
    expect(row.status).toBe('DRAFT')
    // The seller's own name from the identity record, not "MyVow".
    expect(row.sellerName).toMatch(/^U N\d+$/)
    expect(row.displayPrice).toBeGreaterThan(5)
  })
})

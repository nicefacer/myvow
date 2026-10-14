/**
 * @jest-environment node
 */

/**
 * A buyer's shop purchases (Slice 23e) against a real database: only their own
 * paid orders; a Download only for a paid, unrefunded digital line (and the
 * media check agrees); shipping state for physical goods.
 * Run `npm run test:db:reset` first.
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
const { listBuyerShopOrders } = require('@/lib/shop/buyer') as typeof import('@/lib/shop/buyer')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0

async function makeUser(role: 'MEMBER' | 'COACH' = 'MEMBER') {
  n += 1
  return (
    await prisma.user.create({
      data: { email: `shopb-${n}-${run}@example.test`, firstName: 'U', lastName: `N${n}`, role },
      select: { id: true },
    })
  ).id
}
async function digitalProduct(seller: string) {
  n += 1
  const p = await prisma.product.create({
    data: { name: `Workbook ${n}`, slug: `shopb-${n}-${run}`, description: 'd', category: 'Books', tags: '', images: '[]', price: 12, status: 'PUBLISHED', sellerUserId: seller, isPhysical: false },
    select: { id: true },
  })
  const media = await prisma.mediaObject.create({
    data: { ownerUserId: seller, purpose: 'shop-product-file', scopeId: p.id, key: `shop-files/${run}-${n}.pdf`, contentType: 'application/pdf', sizeBytes: 10, originalName: 'w.pdf', status: 'READY' },
    select: { id: true },
  })
  await prisma.product.update({ where: { id: p.id }, data: { digitalMediaId: media.id } })
  return { id: p.id, mediaId: media.id }
}
async function physicalProduct() {
  n += 1
  return prisma.product.create({
    data: { name: `Mug ${n}`, slug: `shopb-m-${n}-${run}`, description: 'd', category: 'Accessories', tags: '', images: '[]', price: 15, status: 'PUBLISHED', isPhysical: true, inventory: 5, shippingCents: 400 },
    select: { id: true },
  })
}
async function paid(buyer: string, items: { productId: string; quantity: number }[]) {
  const { orderId } = await shop.startShopCheckout(
    { items, ownerUserId: buyer, paidByUserId: null, customerEmail: null, guestEmail: null, baseUrl: 'https://x.test', successPath: '/s', cancelPath: '/c' },
    { createCheckoutSession: async () => ({ id: `cs_${run}_${++n}`, url: 'https://x.test' }) }
  )
  const o = await prisma.order.findUniqueOrThrow({ where: { id: orderId } })
  await shop.markShopOrderPaid({
    id: o.stripeCheckoutSessionId,
    metadata: { orderId },
    amount_subtotal: o.totalCents,
    amount_total: o.totalCents,
    total_details: { amount_tax: 0 },
    currency: 'usd',
    payment_status: 'paid',
    payment_intent: `pi_${orderId}`,
  } as never)
  return orderId
}

beforeAll(async () => {
  const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (current_database !== TEST_DB) throw new Error(`Refusing to run against ${current_database}`)
})

afterAll(async () => {
  await prisma.$disconnect()
})

it('lists only my paid orders, with a download for each paid digital item', async () => {
  const seller = await makeUser('COACH')
  const buyer = await makeUser()
  const other = await makeUser()
  const book = await digitalProduct(seller)
  const mug = await physicalProduct()
  const mine = await paid(buyer, [{ productId: book.id, quantity: 1 }, { productId: mug.id, quantity: 1 }])
  await paid(other, [{ productId: book.id, quantity: 1 }])
  // An unpaid checkout is not a purchase.
  await shop.startShopCheckout(
    { items: [{ productId: book.id, quantity: 1 }], ownerUserId: buyer, paidByUserId: null, customerEmail: null, guestEmail: null, baseUrl: 'https://x.test', successPath: '/s', cancelPath: '/c' },
    { createCheckoutSession: async () => ({ id: `cs_${run}_${++n}`, url: 'https://x.test' }) }
  )

  const orders = await listBuyerShopOrders(buyer)
  expect(orders.map((o) => o.id)).toEqual([mine])
  const [order] = orders
  const bookLine = order.items.find((i) => i.name.startsWith('Workbook'))!
  const mugLine = order.items.find((i) => i.name.startsWith('Mug'))!
  expect(bookLine.downloadHref).toBe(`/api/media/objects/${book.mediaId}`)
  expect(mugLine.downloadHref).toBeNull()
  expect(order.shipping).toEqual({ status: 'PENDING', carrier: null, trackingNumber: null })
})

it('REGRESSION: a refunded line shows no download', async () => {
  const seller = await makeUser('COACH')
  const buyer = await makeUser()
  const book = await digitalProduct(seller)
  const orderId = await paid(buyer, [{ productId: book.id, quantity: 1 }])
  await prisma.orderItem.updateMany({ where: { orderId }, data: { refundedAt: new Date() } })
  const [order] = await listBuyerShopOrders(buyer)
  expect(order.items[0]).toMatchObject({ refunded: true, downloadHref: null })
  expect(order.shipping).toBeNull()
})

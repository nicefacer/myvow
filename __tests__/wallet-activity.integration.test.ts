/**
 * @jest-environment node
 */

/**
 * Earnings shows every transaction in and out (owner decision 2026-10-14):
 * wallet entries AND what the user paid by card, never another user's rows,
 * plus the metrics. Run `npm run test:db:reset` first.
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
const { moneyActivity, activityMetrics } = require('@/lib/wallet/activity') as typeof import('@/lib/wallet/activity')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0
async function makeUser() {
  n += 1
  return (
    await prisma.user.create({
      data: { email: `act-${n}-${run}@example.test`, firstName: 'A', lastName: `N${n}`, role: 'COACH' },
      select: { id: true },
    })
  ).id
}
async function paidOrder(userId: string, totalCents: number, paidAt: Date) {
  n += 1
  return prisma.order.create({
    data: {
      orderNumber: `ACT-${run}-${n}`,
      userId,
      subtotal: totalCents / 100,
      tax: 0,
      shipping: 0,
      total: totalCents / 100,
      shippingAddress: 'x',
      billingAddress: 'x',
      paymentStatus: 'PAID',
      totalCents,
      paidAt,
    },
    select: { id: true, orderNumber: true },
  })
}

beforeAll(async () => {
  const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (current_database !== TEST_DB) throw new Error(`Refusing to run against ${current_database}`)
})
afterAll(async () => {
  await prisma.$disconnect()
})

describe('moneyActivity', () => {
  it('merges wallet entries with card purchases, newest first, only for the user', async () => {
    const me = await makeUser()
    const other = await makeUser()
    const now = new Date()
    const earlier = new Date(now.getTime() - 60_000)
    await prisma.shopSellerLedgerEntry.create({
      data: { sellerUserId: me, kind: 'SESSION_EARNING', amountCents: 7_980, sourceRef: `escrow:act-${run}`, availableAt: earlier, createdAt: earlier },
    })
    await prisma.shopSellerLedgerEntry.create({
      data: { sellerUserId: me, kind: 'WITHDRAWAL', amountCents: -5_000, availableAt: now },
    })
    const order = await paidOrder(me, 2_599, now)
    await paidOrder(other, 99_999, now)

    const rows = await moneyActivity(me, new Date(now.getTime() + 1000))
    expect(rows.map((r) => [r.category, r.direction, r.amountCents, r.via])).toEqual(
      expect.arrayContaining([
        ['earning', 'IN', 7_980, 'wallet'],
        ['withdrawal', 'OUT', 5_000, 'bank'],
        ['purchase', 'OUT', 2_599, 'card'],
      ])
    )
    expect(rows).toHaveLength(3)
    expect(rows.find((r) => r.category === 'purchase')?.note).toBe(order.orderNumber)
    expect(rows[rows.length - 1].category).toBe('earning')
  })

  it('shows a refund back to the card as money in', async () => {
    const me = await makeUser()
    const order = await paidOrder(me, 3_000, new Date())
    const product = await prisma.product.create({
      data: { name: 'Devotional', slug: `act-p-${run}-${n}`, description: 'd', price: 25, category: 'Books', isPhysical: false, tags: '[]', images: '[]' },
      select: { id: true },
    })
    await prisma.orderItem.create({
      data: { orderId: order.id, productId: product.id, quantity: 1, unitPrice: 25, totalPrice: 25, refundedCents: 2_500, refundedAt: new Date() },
    })
    const rows = await moneyActivity(me)
    expect(rows.find((r) => r.category === 'refund')).toMatchObject({ direction: 'IN', amountCents: 2_500, via: 'card' })
  })
})

describe('activityMetrics', () => {
  it('totals this month, all time and the last six months', () => {
    const now = new Date(Date.UTC(2026, 9, 14))
    const lastMonth = new Date(Date.UTC(2026, 8, 3))
    const row = (at: Date, direction: 'IN' | 'OUT', category: 'earning' | 'purchase' | 'withdrawal', amountCents: number) => ({
      id: `${at.getTime()}-${category}-${amountCents}`,
      at,
      direction,
      category,
      label: 'x',
      note: null,
      amountCents,
      via: 'wallet' as const,
      pending: false,
    })
    const m = activityMetrics(
      [row(now, 'IN', 'earning', 1_000), row(now, 'OUT', 'purchase', 300), row(lastMonth, 'OUT', 'withdrawal', 500)],
      now
    )
    expect(m.thisMonth).toEqual({ inCents: 1_000, outCents: 300, netCents: 700, count: 2 })
    expect(m.allTime).toMatchObject({ earnedCents: 1_000, spentCents: 300, withdrawnCents: 500 })
    expect(m.byMonth).toHaveLength(6)
    expect(m.byMonth[5]).toEqual({ month: '2026-10', inCents: 1_000, outCents: 300 })
    expect(m.byMonth[4]).toEqual({ month: '2026-09', inCents: 0, outCents: 500 })
  })
})

describe('myShopMetrics', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { myShopMetrics } = require('@/lib/shop/hub-metrics') as typeof import('@/lib/shop/hub-metrics')
  /* eslint-enable @typescript-eslint/no-require-imports */

  it('counts my listings, my sales (not refunded) and my purchases only', async () => {
    const seller = await makeUser()
    const buyer = await makeUser()
    const product = (status: 'PUBLISHED' | 'DRAFT') => {
      n += 1
      return prisma.product.create({
        data: { name: `Guide ${n}`, slug: `hub-${run}-${n}`, description: 'd', price: 10, category: 'Books', isPhysical: false, tags: '[]', images: '[]', status, sellerUserId: seller },
        select: { id: true, name: true },
      })
    }
    const live = await product('PUBLISHED')
    await product('DRAFT')
    const order = await paidOrder(buyer, 2_400, new Date())
    await prisma.orderItem.create({
      data: { orderId: order.id, productId: live.id, quantity: 2, unitPrice: 10, totalPrice: 20, sellerUserId: seller, unitPriceCents: 1_000 },
    })
    await prisma.orderItem.create({
      data: { orderId: order.id, productId: live.id, quantity: 1, unitPrice: 10, totalPrice: 10, sellerUserId: seller, unitPriceCents: 1_000, refundedCents: 1_000, refundedAt: new Date() },
    })

    const mine = await myShopMetrics(seller)
    expect(mine.listings).toEqual({ live: 1, inReview: 0, drafts: 1 })
    expect(mine.sales).toMatchObject({ thisMonthCount: 2, thisMonthCents: 2_000, allTimeCount: 2, allTimeCents: 2_000 })
    expect(mine.topProduct).toEqual({ name: live.name, sold: 2 })
    expect(mine.purchases).toEqual({ orders: 0, items: 0, spentCents: 0 })

    const theirs = await myShopMetrics(buyer)
    expect(theirs.purchases).toEqual({ orders: 1, items: 3, spentCents: 2_400 })
    expect(theirs.sales.allTimeCount).toBe(0)
  })
})

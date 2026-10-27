/**
 * @jest-environment node
 */

/**
 * Sellers in the shop (Slice 23b) against a real database. Pins: a paid order
 * credits each seller exactly the product price, once; MyVow's own lines
 * credit nobody; the balance splits pending from available by the refund
 * hold; the ledger cannot be edited; a seller attaches only their own upload
 * and cannot submit without a file; an admin cannot approve a digital product
 * with no file; and the download is readable only by the seller, admins and
 * buyers with a paid, unrefunded order. Run `npm run test:db:reset` first.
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

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const shop = require('@/lib/shop/orders') as typeof import('@/lib/shop/orders')
const ledger = require('@/lib/shop/ledger') as typeof import('@/lib/shop/ledger')
const products = require('@/lib/shop/products') as typeof import('@/lib/shop/products')
const { canReadMedia } = require('@/lib/storage/media-service') as typeof import('@/lib/storage/media-service')
const approvalRoute = require('@/app/api/admin/content-approval/route') as typeof import('@/app/api/admin/content-approval/route')
const sellerRoute = require('@/app/api/shop/seller/route') as typeof import('@/app/api/shop/seller/route')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0
const DAY = 86_400_000

type Role = 'MEMBER' | 'COACH' | 'STAFF' | 'ADMIN'
async function makeUser(role: Role = 'MEMBER') {
  n += 1
  return (
    await prisma.user.create({
      data: { email: `shops-${n}-${run}@example.test`, firstName: 'U', lastName: `N${n}`, role },
      select: { id: true },
    })
  ).id
}
async function makeProduct(sellerUserId: string | null, price = 20, status: 'PUBLISHED' | 'DRAFT' = 'PUBLISHED') {
  n += 1
  return prisma.product.create({
    data: { name: `P ${n}`, slug: `shops-${n}-${run}`, description: 'd', category: 'Books', tags: '', images: '[]', price, status, sellerUserId, isPhysical: false },
    select: { id: true, slug: true },
  })
}
async function makeFile(ownerUserId: string, productId: string, status = 'READY') {
  n += 1
  return prisma.mediaObject.create({
    data: {
      ownerUserId,
      purpose: 'shop-product-file',
      scopeId: productId,
      key: `shop-files/${run}-${n}.pdf`,
      contentType: 'application/pdf',
      sizeBytes: 1000,
      originalName: 'workbook.pdf',
      status: status as never,
    },
    select: { id: true, ownerUserId: true, purpose: true, scopeId: true, status: true },
  })
}
const fakeStripe = () => ({ createCheckoutSession: jest.fn(async (_p: unknown) => ({ id: `cs_${run}_${++n}`, url: 'https://checkout.stripe.test' })) })

async function paidOrder(buyer: string, items: { productId: string; quantity: number }[]) {
  const { orderId } = await shop.startShopCheckout(
    { items, ownerUserId: buyer, paidByUserId: null, customerEmail: null, guestEmail: null, baseUrl: 'https://x.test', successPath: '/s', cancelPath: '/c' },
    fakeStripe()
  )
  const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } })
  const session = {
    id: order.stripeCheckoutSessionId,
    metadata: { orderId },
    amount_subtotal: order.totalCents,
    amount_total: order.totalCents,
    total_details: { amount_tax: 0 },
    currency: 'usd',
    payment_status: 'paid',
    payment_intent: `pi_${orderId}`,
  }
  await shop.markShopOrderPaid(session as never)
  return orderId
}

beforeAll(async () => {
  const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (current_database !== TEST_DB) throw new Error(`Refusing to run against ${current_database}`)
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('earnings', () => {
  it('REGRESSION: a paid order credits each seller exactly the product price, once; MyVow lines credit nobody', async () => {
    const buyer = await makeUser()
    const seller = await makeUser('COACH')
    const theirs = await makeProduct(seller, 20)
    const ministry = await makeProduct(null, 30)
    const orderId = await paidOrder(buyer, [{ productId: theirs.id, quantity: 2 }, { productId: ministry.id, quantity: 1 }])

    const entries = await prisma.shopSellerLedgerEntry.findMany({ where: { sellerUserId: seller } })
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({ kind: 'SALE', amountCents: 4_000 })

    // A redelivered webhook credits nothing twice.
    expect(await ledger.creditSales(orderId)).toBe(0)
    expect(await prisma.shopSellerLedgerEntry.count({ where: { sellerUserId: seller } })).toBe(1)
  })

  it('a digital sale is available the moment it is credited', async () => {
    const buyer = await makeUser()
    const seller = await makeUser('STAFF')
    const p = await makeProduct(seller, 15)
    await paidOrder(buyer, [{ productId: p.id, quantity: 1 }])
    const balance = await ledger.sellerBalance(seller, new Date())
    expect(balance).toMatchObject({ availableCents: 1_500, pendingCents: 0, lifetimeSalesCents: 1_500 })
  })

  it('an operator-set SHOP_EARNING_HOLD_DAYS still holds a sale, then releases it', async () => {
    const buyer = await makeUser()
    const seller = await makeUser('STAFF')
    const p = await makeProduct(seller, 15)
    const prior = process.env.SHOP_EARNING_HOLD_DAYS
    process.env.SHOP_EARNING_HOLD_DAYS = '7'
    try {
      await paidOrder(buyer, [{ productId: p.id, quantity: 1 }])
    } finally {
      if (prior === undefined) delete process.env.SHOP_EARNING_HOLD_DAYS
      else process.env.SHOP_EARNING_HOLD_DAYS = prior
    }
    const now = await ledger.sellerBalance(seller)
    expect(now).toMatchObject({ availableCents: 0, pendingCents: 1_500, lifetimeSalesCents: 1_500 })
    const later = await ledger.sellerBalance(seller, new Date(Date.now() + 8 * DAY))
    expect(later).toMatchObject({ availableCents: 1_500, pendingCents: 0 })
  })

  it('REGRESSION: the ledger is append-only -- an entry cannot be edited or deleted', async () => {
    const buyer = await makeUser()
    const seller = await makeUser('COACH')
    const p = await makeProduct(seller, 10)
    await paidOrder(buyer, [{ productId: p.id, quantity: 1 }])
    const entry = await prisma.shopSellerLedgerEntry.findFirstOrThrow({ where: { sellerUserId: seller } })
    await expect(prisma.shopSellerLedgerEntry.update({ where: { id: entry.id }, data: { amountCents: 999_999 } })).rejects.toThrow()
    await expect(prisma.shopSellerLedgerEntry.delete({ where: { id: entry.id } })).rejects.toThrow()
  })

  /**
   * REGRESSION: nor can the ledger be emptied.
   *
   * The guard above is FOR EACH ROW and Postgres never offers a TRUNCATE to a
   * row-level trigger, so no entry could be edited while all of them could be
   * removed in one statement -- which leaves a seller's balance explained by
   * nothing. Refused since
   * 20261027214040_remaining_append_only_logs_refuse_truncate.
   *
   * Inside a transaction that always rolls back, so a missing guard fails this
   * test instead of emptying myvow_test for the suites that follow.
   */
  it('REGRESSION: the ledger cannot be truncated', async () => {
    const buyer = await makeUser()
    const seller = await makeUser('COACH')
    const p = await makeProduct(seller, 10)
    await paidOrder(buyer, [{ productId: p.id, quantity: 1 }])
    const before = await prisma.shopSellerLedgerEntry.count()
    expect(before).toBeGreaterThan(0)

    await expect(
      prisma.$transaction(async (tx: { $executeRawUnsafe(sql: string): Promise<number> }) => {
        await tx.$executeRawUnsafe('TRUNCATE shop_seller_ledger')
        throw new Error('TRUNCATE was not refused')
      })
    ).rejects.toThrow(/shop_seller_ledger is append-only \(attempted TRUNCATE\)/)

    expect(await prisma.shopSellerLedgerEntry.count()).toBe(before)
  })

  it("the seller API returns only the caller's own shop, and refuses non-sellers", async () => {
    const seller = await makeUser('COACH')
    const other = await makeUser('COACH')
    await makeProduct(seller)
    await makeProduct(other)
    getServerSession.mockResolvedValue({ user: { id: seller } })
    const body = (await (await sellerRoute.GET()).json()) as { products: { id: string }[] }
    const mine = await prisma.product.findMany({ where: { sellerUserId: seller }, select: { id: true } })
    expect(body.products.map((p) => p.id).sort()).toEqual(mine.map((p) => p.id).sort())
    getServerSession.mockResolvedValue({ user: { id: await makeUser('MEMBER') } })
    expect((await sellerRoute.GET()).status).toBe(403)
  })
})

describe('listing a digital product', () => {
  it('REGRESSION: a seller attaches only a finished upload made for this product', async () => {
    const seller = await makeUser('COACH')
    const actor = { userId: seller, role: 'COACH' as const }
    const p = await makeProduct(seller, 10, 'DRAFT')
    const elsewhere = await makeProduct(seller, 10, 'DRAFT')
    const wrongScope = await makeFile(seller, elsewhere.id)
    const unfinished = await makeFile(seller, p.id, 'PENDING')
    await expect(products.updateShopProduct(actor, p.slug, { digitalMediaId: wrongScope.id })).rejects.toMatchObject({ status: 400 })
    await expect(products.updateShopProduct(actor, p.slug, { digitalMediaId: unfinished.id })).rejects.toMatchObject({ status: 400 })
    const good = await makeFile(seller, p.id)
    await products.updateShopProduct(actor, p.slug, { digitalMediaId: good.id })
    expect((await prisma.product.findUniqueOrThrow({ where: { id: p.id } })).digitalMediaId).toBe(good.id)
  })

  it('REGRESSION: cannot be submitted, nor approved, without its file', async () => {
    const seller = await makeUser('COACH')
    const actor = { userId: seller, role: 'COACH' as const }
    const p = await makeProduct(seller, 10, 'DRAFT')
    await expect(products.submitShopProduct(actor, p.slug)).rejects.toMatchObject({ status: 409 })

    // Even if it reached the queue, approval refuses a digital product with no file.
    await prisma.product.update({ where: { id: p.id }, data: { status: 'PENDING_APPROVAL' } })
    getServerSession.mockResolvedValue({ user: { id: await makeUser('ADMIN'), role: 'ADMIN' } })
    const res = await approvalRoute.PATCH(
      new Request('http://x/api/admin/content-approval', {
        method: 'PATCH',
        body: JSON.stringify({ entityId: p.id, entityType: 'PRODUCT', action: 'APPROVE' }),
      }) as never
    )
    expect(res.status).toBe(409)
    expect((await prisma.product.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('PENDING_APPROVAL')
  })

  it('with a file: submit, approve, and the seller is told', async () => {
    const seller = await makeUser('COACH')
    const actor = { userId: seller, role: 'COACH' as const }
    const p = await makeProduct(seller, 10, 'DRAFT')
    const file = await makeFile(seller, p.id)
    await products.updateShopProduct(actor, p.slug, { digitalMediaId: file.id })
    expect((await products.submitShopProduct(actor, p.slug)).status).toBe('PENDING_APPROVAL')
    getServerSession.mockResolvedValue({ user: { id: await makeUser('ADMIN'), role: 'ADMIN' } })
    const res = await approvalRoute.PATCH(
      new Request('http://x', { method: 'PATCH', body: JSON.stringify({ entityId: p.id, entityType: 'PRODUCT', action: 'APPROVE' }) }) as never
    )
    expect(res.status).toBe(200)
    expect((await prisma.product.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('PUBLISHED')
    expect(await prisma.notification.count({ where: { userId: seller, title: 'Content Approved' } })).toBe(1)
  })
})

describe('who can download', () => {
  it('REGRESSION: the seller, an admin, and a paying buyer -- nobody else, and not after a refund', async () => {
    const seller = await makeUser('COACH')
    const buyer = await makeUser()
    const stranger = await makeUser()
    const admin = await makeUser('ADMIN')
    const p = await makeProduct(seller, 10)
    const file = await makeFile(seller, p.id)
    await prisma.product.update({ where: { id: p.id }, data: { digitalMediaId: file.id } })

    const as = (userId: string, role: Role) => ({ userId, role })
    expect(await canReadMedia(as(seller, 'COACH'), file)).toBe(true)
    expect(await canReadMedia(as(admin, 'ADMIN'), file)).toBe(true)
    expect(await canReadMedia(as(buyer, 'MEMBER'), file)).toBe(false)
    expect(await canReadMedia(null, file)).toBe(false)

    const orderId = await paidOrder(buyer, [{ productId: p.id, quantity: 1 }])
    expect(await canReadMedia(as(buyer, 'MEMBER'), file)).toBe(true)
    expect(await canReadMedia(as(stranger, 'MEMBER'), file)).toBe(false)

    await prisma.orderItem.updateMany({ where: { orderId }, data: { refundedAt: new Date() } })
    expect(await canReadMedia(as(buyer, 'MEMBER'), file)).toBe(false)
  })
})

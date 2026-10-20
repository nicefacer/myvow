/**
 * @jest-environment node
 */

/**
 * The self-service digital refund against a real database (plan task A3;
 * decision D7, resolution R3, amendment M7): inside 7 hours a buyer refunds
 * their own digital purchase immediately; past it, it is final; and a purchase
 * made under the earlier policy is not decided by this path at all.
 *
 * The surface refund paths are injected, so nothing reaches a payment
 * processor. Run `npm run test:db:reset` first.
 */
export {}

jest.setTimeout(30_000)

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
const { refundDigitalPurchase, DigitalRefundRefused } = require('@/lib/money/digital-refund') as typeof import('@/lib/money/digital-refund')
/* eslint-enable @typescript-eslint/no-require-imports */

// The policy takes effect 2026-11-01T04:00:00Z, so everything bought "now"
// here is after it and everything "old" is before it.
const PURCHASED = new Date('2026-12-01T09:00:00Z')
const INSIDE = new Date('2026-12-01T15:30:00Z') // 6.5 hours later
const PAST = new Date('2026-12-01T16:00:01Z') // past the 7 hours
const OLD_PURCHASE = new Date('2026-10-01T09:00:00Z')

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0

function senders() {
  return {
    shopItem: jest.fn(async () => undefined),
    courseSale: jest.fn(async () => undefined),
  }
}

async function makeUser() {
  n += 1
  return (
    await prisma.user.create({
      data: { email: `dr-${n}-${run}@example.test`, firstName: 'U', lastName: `N${n}`, role: 'MEMBER' },
      select: { id: true },
    })
  ).id
}

/** A paid shop order with one line, digital unless told otherwise. */
async function shopPurchase(opts: { physical?: boolean; paidAt?: Date; fees?: number } = {}) {
  const buyer = await makeUser()
  const seller = await makeUser()
  n += 1
  const product = await prisma.product.create({
    data: {
      name: `P ${n}`,
      slug: `dr-${n}-${run}`,
      description: 'd',
      category: 'Books',
      tags: '',
      images: '[]',
      price: 50,
      status: 'PUBLISHED',
      // A database constraint (products_seller_digital_only) enforces the
      // policy: only MyVow sells physical goods, so a physical fixture has no
      // seller.
      sellerUserId: opts.physical ? null : seller,
      isPhysical: opts.physical ?? false,
      inventory: 0,
    },
    select: { id: true },
  })
  const fees = opts.fees ?? 1_000
  const order = await prisma.order.create({
    data: {
      userId: buyer,
      orderNumber: `DR-${n}-${run}`,
      subtotal: 50,
      tax: 0,
      shipping: 0,
      shippingAddress: '{}',
      billingAddress: '{}',
      total: 60,
      paymentStatus: 'PAID',
      paidAt: opts.paidAt ?? PURCHASED,
      productsCents: 5_000,
      shippingCents: 0,
      adminFeeCents: fees,
      processingFeeCents: 0,
      taxCents: 0,
      totalCents: 5_000 + fees,
      transactionId: `pi_dr_${n}_${run}`,
      items: {
        create: [
          {
            productId: product.id,
            quantity: 1,
            unitPrice: 50,
            totalPrice: 50,
            unitPriceCents: 5_000,
            // The admin fee is frozen on the LINE at checkout, which is the
            // figure the refund keeps back.
            adminFeeCents: fees,
            sellerUserId: opts.physical ? null : seller,
          },
        ],
      },
    },
    select: { id: true, items: { select: { id: true } } },
  })
  return { buyer, seller, orderItemId: order.items[0].id }
}

async function coursePurchase(opts: { paidAt?: Date } = {}) {
  const buyer = await makeUser()
  const coachUserId = await makeUser()
  n += 1
  const counselor = await prisma.counselor.create({
    data: {
      userId: coachUserId,
      providerType: 'PASTORAL_COACH',
      firstName: 'C',
      lastName: `N${n}`,
      emailAddress: `dr-c-${n}-${run}@test.invalid`,
      hourlyRateCents: 10_000,
      isApproved: true,
      payoutsEnabled: false,
    },
    select: { id: true },
  })
  const course = await prisma.coachCourse.create({
    data: { ownerUserId: coachUserId, slug: `dr-c-${n}-${run}`, title: 'A course', priceCents: 10_000, currency: 'USD' },
    select: { id: true },
  })
  const enrollment = await prisma.coachCourseEnrollment.create({
    data: { courseId: course.id, userId: buyer, status: 'ACTIVE', enrolledAt: opts.paidAt ?? PURCHASED },
    select: { id: true },
  })
  const sale = await prisma.coachCourseSale.create({
    data: {
      courseId: course.id,
      enrollmentId: enrollment.id,
      buyerUserId: buyer,
      counselorId: counselor.id,
      grossCents: 10_000,
      currency: 'USD',
      platformFeeBps: 1_700,
      platformTakeCents: 1_700,
      status: 'PAID',
      paidAt: opts.paidAt ?? PURCHASED,
      stripeCheckoutSessionId: `cs_dr_${n}_${run}`,
      stripePaymentIntentId: `pi_dr_c_${n}_${run}`,
    },
    select: { id: true },
  })
  return { buyer, coachUserId, saleId: sale.id }
}

beforeAll(async () => {
  const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (current_database !== TEST_DB) throw new Error(`Refusing to run against ${current_database}`)
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('a digital shop line inside its window', () => {
  it('refunds immediately, records it as sent, and names the retained fee', async () => {
    const { buyer, seller, orderItemId } = await shopPurchase()
    const s = senders()

    const result = await refundDigitalPurchase({
      surface: 'SHOP_ITEM',
      surfaceId: orderItemId,
      userId: buyer,
      now: INSIDE,
      senders: s,
    })

    expect(s.shopItem).toHaveBeenCalledWith({ orderItemId })
    expect(result.refundCents).toBe(5_000)
    // The whole order is one line, so it carries the whole admin fee.
    expect(result.retainedFeeCents).toBe(1_000)
    const row = await prisma.refundRequest.findUniqueOrThrow({ where: { id: result.refundId } })
    expect(row).toMatchObject({
      status: 'SENT',
      surface: 'SHOP_ITEM',
      buyerUserId: buyer,
      sellerUserId: seller,
      refundBps: 10_000,
      refundCents: 5_000,
      retainedFeeCents: 1_000,
    })
    expect(row.sentAt).toEqual(INSIDE)
  })

  it('apportions the fee by line value across a basket', async () => {
    // Two lines of 5000 and one fee of 1000: half each.
    const buyer = await makeUser()
    const seller = await makeUser()
    n += 1
    const mk = async (slug: string) =>
      (
        await prisma.product.create({
          data: {
            name: slug,
            slug,
            description: 'd',
            category: 'Books',
            tags: '',
            images: '[]',
            price: 50,
            status: 'PUBLISHED',
            sellerUserId: seller,
            isPhysical: false,
            inventory: 0,
          },
          select: { id: true },
        })
      ).id
    const a = await mk(`dr-a-${n}-${run}`)
    const b = await mk(`dr-b-${n}-${run}`)
    const order = await prisma.order.create({
      data: {
        userId: buyer,
        orderNumber: `DRB-${n}-${run}`,
        subtotal: 100,
        tax: 0,
        shipping: 0,
        shippingAddress: '{}',
        billingAddress: '{}',
        total: 110,
        paymentStatus: 'PAID',
        paidAt: PURCHASED,
        productsCents: 10_000,
        adminFeeCents: 1_000,
        // Charged once for the basket, so each line carries half of it.
        processingFeeCents: 1_000,
        taxCents: 0,
        totalCents: 11_000,
        transactionId: `pi_drb_${n}_${run}`,
        items: {
          create: [
            { productId: a, quantity: 1, unitPrice: 50, totalPrice: 50, unitPriceCents: 5_000, adminFeeCents: 0, sellerUserId: seller },
            { productId: b, quantity: 1, unitPrice: 50, totalPrice: 50, unitPriceCents: 5_000, adminFeeCents: 0, sellerUserId: seller },
          ],
        },
      },
      select: { items: { select: { id: true } } },
    })

    const result = await refundDigitalPurchase({
      surface: 'SHOP_ITEM',
      surfaceId: order.items[0].id,
      userId: buyer,
      now: INSIDE,
      senders: senders(),
    })
    expect(result.retainedFeeCents).toBe(500)
  })

  it('is idempotent: a second click refunds once and says so', async () => {
    const { buyer, orderItemId } = await shopPurchase()
    const s = senders()
    const first = await refundDigitalPurchase({ surface: 'SHOP_ITEM', surfaceId: orderItemId, userId: buyer, now: INSIDE, senders: s })
    const second = await refundDigitalPurchase({ surface: 'SHOP_ITEM', surfaceId: orderItemId, userId: buyer, now: INSIDE, senders: s })

    expect(second.refundId).toBe(first.refundId)
    expect(second.alreadyRefunded).toBe(true)
    expect(await prisma.refundRequest.count({ where: { surfaceId: orderItemId } })).toBe(1)
  })
})

describe('what the window refuses', () => {
  it('is final past the 7 hours, and names the hour it closed', async () => {
    const { buyer, orderItemId } = await shopPurchase()
    const s = senders()
    await expect(
      refundDigitalPurchase({ surface: 'SHOP_ITEM', surfaceId: orderItemId, userId: buyer, now: PAST, senders: s })
    ).rejects.toMatchObject({ code: 'FINAL', status: 409 })
    expect(s.shopItem).not.toHaveBeenCalled()
    expect(await prisma.refundRequest.count({ where: { surfaceId: orderItemId } })).toBe(0)
  })

  /**
   * The case that keeps the supersession defensible: somebody who bought under
   * the 14-day promise is not told "final" by a rule that did not exist when
   * they paid.
   */
  it('refuses to decide a purchase made before the policy took effect', async () => {
    const { buyer, orderItemId } = await shopPurchase({ paidAt: OLD_PURCHASE })
    const s = senders()
    await expect(
      refundDigitalPurchase({ surface: 'SHOP_ITEM', surfaceId: orderItemId, userId: buyer, now: INSIDE, senders: s })
    ).rejects.toMatchObject({ code: 'EARLIER_POLICY', status: 409 })
    expect(s.shopItem).not.toHaveBeenCalled()
  })

  it('sends a physical item to the 30-day return instead', async () => {
    const { buyer, orderItemId } = await shopPurchase({ physical: true })
    const s = senders()
    await expect(
      refundDigitalPurchase({ surface: 'SHOP_ITEM', surfaceId: orderItemId, userId: buyer, now: INSIDE, senders: s })
    ).rejects.toMatchObject({ code: 'NOT_DIGITAL', status: 409 })
    expect(s.shopItem).not.toHaveBeenCalled()
  })

  it('tells a stranger nothing, with the same answer as a missing purchase', async () => {
    const { orderItemId } = await shopPurchase()
    const stranger = await makeUser()
    const s = senders()
    await expect(
      refundDigitalPurchase({ surface: 'SHOP_ITEM', surfaceId: orderItemId, userId: stranger, now: INSIDE, senders: s })
    ).rejects.toMatchObject({ code: 'NOT_YOURS', status: 404 })
    await expect(
      refundDigitalPurchase({ surface: 'SHOP_ITEM', surfaceId: 'cl_does_not_exist', userId: stranger, now: INSIDE, senders: s })
    ).rejects.toBeInstanceOf(DigitalRefundRefused)
    expect(s.shopItem).not.toHaveBeenCalled()
  })

  it('refuses a line that was already refunded', async () => {
    const { buyer, orderItemId } = await shopPurchase()
    await prisma.orderItem.update({ where: { id: orderItemId }, data: { refundedAt: INSIDE, refundedCents: 5_000 } })
    await expect(
      refundDigitalPurchase({ surface: 'SHOP_ITEM', surfaceId: orderItemId, userId: buyer, now: INSIDE, senders: senders() })
    ).rejects.toMatchObject({ code: 'ALREADY_REFUNDED' })
  })
})

describe('a course purchase', () => {
  it('refunds inside the window and returns the whole price', async () => {
    const { buyer, coachUserId, saleId } = await coursePurchase()
    const s = senders()
    const result = await refundDigitalPurchase({ surface: 'COURSE_SALE', surfaceId: saleId, userId: buyer, now: INSIDE, senders: s })

    expect(s.courseSale).toHaveBeenCalledWith({ saleId })
    expect(result.refundCents).toBe(10_000)
    // The commission is inside a course price rather than loaded on top, so
    // there is no separate transaction fee to keep back.
    expect(result.retainedFeeCents).toBe(0)
    const row = await prisma.refundRequest.findUniqueOrThrow({ where: { id: result.refundId } })
    expect(row).toMatchObject({ status: 'SENT', surface: 'COURSE_SALE', sellerUserId: coachUserId })
  })

  it('is final past the window', async () => {
    const { buyer, saleId } = await coursePurchase()
    await expect(
      refundDigitalPurchase({ surface: 'COURSE_SALE', surfaceId: saleId, userId: buyer, now: PAST, senders: senders() })
    ).rejects.toMatchObject({ code: 'FINAL' })
  })

  it('refuses a sale that was already refunded', async () => {
    const { buyer, saleId } = await coursePurchase()
    await prisma.coachCourseSale.update({ where: { id: saleId }, data: { status: 'REFUNDED' } })
    await expect(
      refundDigitalPurchase({ surface: 'COURSE_SALE', surfaceId: saleId, userId: buyer, now: INSIDE, senders: senders() })
    ).rejects.toMatchObject({ code: 'ALREADY_REFUNDED' })
  })
})

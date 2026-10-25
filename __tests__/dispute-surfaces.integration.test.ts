/**
 * @jest-environment node
 */

/**
 * Disputes on every surface, against a real database (plan task B4; decisions
 * D10, D11 and D5).
 *
 * The rule each case is really about: a claim freezes the money on whatever
 * was bought. Each surface releases money its own way -- an escrow's state
 * machine, the course settlement sweep, the coach order sweep, and a shop
 * credit that has already landed in the wallet -- so each needs its own freeze,
 * and a claim that does not stop the money is the hole decision D5 exists to
 * close.
 *
 * Run `npm run test:db:reset` first.
 */
export {}

jest.setTimeout(60_000)

const TEST_DB = 'myvow_test'
function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set; cannot derive the test database URL.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}
process.env.DATABASE_URL = testDatabaseUrl()

const notify = jest.fn()
jest.mock('@/lib/notifications/notify', () => ({ notify: (...a: unknown[]) => notify(...a) }))

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const { fileClaim, ClaimRefused } = require('@/lib/disputes/file') as typeof import('@/lib/disputes/file')
const { respondToClaim, decideCounterOffer, resolveClaimAsAdmin } =
  require('@/lib/disputes/settle') as typeof import('@/lib/disputes/settle')
const { sellerBalance, disputedHoldCents, creditSales } = require('@/lib/shop/ledger') as typeof import('@/lib/shop/ledger')
const { requestWithdrawal } = require('@/lib/money/requests') as typeof import('@/lib/money/requests')
const orders = require('@/lib/coach-products/orders') as typeof import('@/lib/coach-products/orders')
/* eslint-enable @typescript-eslint/no-require-imports */

const PAID = new Date('2026-12-01T09:00:00Z')
const CLAIMED = new Date('2026-12-02T09:00:00Z')
/** After the shop clearing hold, which is when a shop credit is withdrawable. */
const CLEARED = new Date('2026-12-20T09:00:00Z')
/**
 * Inside the weekly withdrawal window (Thursday 24 December, 17:00 Eastern),
 * because a withdrawal is refused outside it before any balance is read -- and
 * what this test is about is the balance.
 */
const IN_WINDOW = new Date('2026-12-24T22:00:00Z')
const DAY = 86_400_000

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0

async function makeUser(role: 'MEMBER' | 'COACH' = 'MEMBER') {
  n += 1
  return (
    await prisma.user.create({
      data: { email: `sf-${n}-${run}@example.test`, firstName: 'U', lastName: `N${n}`, role },
      select: { id: true },
    })
  ).id
}

async function makeCounselor(userId: string) {
  n += 1
  return (
    await prisma.counselor.create({
      data: {
        userId,
        providerType: 'PASTORAL_COACH',
        firstName: 'C',
        lastName: `N${n}`,
        emailAddress: `sf-c-${n}-${run}@test.invalid`,
        hourlyRateCents: 10_000,
        isApproved: true,
        payoutsEnabled: false,
      },
      select: { id: true },
    })
  ).id
}

/** A delivered coach service order, awaiting the buyer's acceptance. */
async function coachOrder() {
  const buyer = await makeUser()
  const coachUserId = await makeUser('COACH')
  const counselorId = await makeCounselor(coachUserId)
  n += 1
  const profile = await prisma.coachProfile.create({
    data: {
      userId: coachUserId,
      handle: `sf-h-${n}-${run}`,
      displayName: 'Coach',
      title: 'T',
      about: 'a',
      isPublished: true,
      counselorId,
    },
    select: { id: true },
  })
  const product = await prisma.coachProduct.create({
    data: {
      profileId: profile.id,
      slug: `sf-p-${n}-${run}`,
      productType: 'ONE_ON_ONE',
      title: 'A service',
      description: 'd',
      visibility: 'PUBLISHED',
      packages: {
        create: [{ tier: 'BASIC', name: 'Basic', priceCents: 30_000, currency: 'USD', deliveryDays: 3 }],
      },
    },
    select: { id: true, packages: { select: { id: true } } },
  })
  const pkg = { id: product.packages[0].id }
  const order = await prisma.coachProductOrder.create({
    data: {
      productId: product.id,
      packageId: pkg.id,
      counselorId,
      buyerUserId: buyer,
      titleSnapshot: 'A service',
      packageSnapshot: {},
      grossCents: 30_000,
      taxCents: 0,
      platformFeeBps: 1_700,
      platformTakeCents: 5_100,
      currency: 'USD',
      status: 'DELIVERED',
      paidAt: PAID,
      deliveredAt: PAID,
      stripePaymentIntentId: `pi_sf_${n}_${run}`,
    },
    select: { id: true },
  })
  return { orderId: order.id, buyerUserId: buyer, coachUserId }
}

async function courseSale() {
  const buyer = await makeUser()
  const coachUserId = await makeUser('COACH')
  const counselorId = await makeCounselor(coachUserId)
  n += 1
  const course = await prisma.coachCourse.create({
    data: { ownerUserId: coachUserId, slug: `sf-c-${n}-${run}`, title: 'A course', priceCents: 10_000, currency: 'USD' },
    select: { id: true },
  })
  const enrollment = await prisma.coachCourseEnrollment.create({
    data: { courseId: course.id, userId: buyer, status: 'ACTIVE', enrolledAt: PAID },
    select: { id: true },
  })
  const sale = await prisma.coachCourseSale.create({
    data: {
      courseId: course.id,
      enrollmentId: enrollment.id,
      buyerUserId: buyer,
      counselorId,
      grossCents: 10_000,
      currency: 'USD',
      platformFeeBps: 1_700,
      platformTakeCents: 1_700,
      status: 'PAID',
      paidAt: PAID,
      stripeCheckoutSessionId: `cs_sf_${n}_${run}`,
      stripePaymentIntentId: `pi_sfc_${n}_${run}`,
    },
    select: { id: true },
  })
  return { saleId: sale.id, buyerUserId: buyer, coachUserId }
}

/** A paid shop line whose seller has already been credited. */
async function shopLine() {
  const buyer = await makeUser()
  const seller = await makeUser('COACH')
  n += 1
  const product = await prisma.product.create({
    data: {
      name: `P ${n}`,
      slug: `sf-s-${n}-${run}`,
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
  const order = await prisma.order.create({
    data: {
      userId: buyer,
      orderNumber: `SF-${n}-${run}`,
      subtotal: 50,
      tax: 0,
      shipping: 0,
      shippingAddress: '{}',
      billingAddress: '{}',
      total: 55,
      paymentStatus: 'PAID',
      paidAt: PAID,
      productsCents: 5_000,
      adminFeeCents: 500,
      processingFeeCents: 0,
      taxCents: 0,
      totalCents: 5_500,
      transactionId: `pi_sfs_${n}_${run}`,
      items: {
        create: [
          {
            productId: product.id,
            quantity: 1,
            unitPrice: 50,
            totalPrice: 50,
            unitPriceCents: 5_000,
            adminFeeCents: 500,
            sellerUserId: seller,
          },
        ],
      },
    },
    select: { id: true, items: { select: { id: true } } },
  })
  // Credit the seller exactly as a paid order does. The ledger is append-only
  // -- a trigger rejects UPDATE -- so the credit cannot be re-dated here; the
  // assertions read the balance AFTER the clearing hold instead, which is also
  // the only moment the money could have been withdrawn anyway.
  await creditSales(order.id, PAID)
  return { orderItemId: order.items[0].id, buyerUserId: buyer, sellerUserId: seller }
}

const claimOf = (id: string) => prisma.disputeClaim.findUniqueOrThrow({ where: { id } })

beforeEach(() => notify.mockReset())

beforeAll(async () => {
  const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (current_database !== TEST_DB) throw new Error(`Refusing to run against ${current_database}`)
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('a coach service order', () => {
  it('freezes the sweep when a claim is filed, so it is neither accepted nor paid', async () => {
    const o = await coachOrder()

    const filed = await fileClaim({
      surface: 'COACH_ORDER',
      surfaceId: o.orderId,
      buyerUserId: o.buyerUserId,
      claimType: 'QUALITY_SHORTFALL',
      requestedRefundBps: 6_000,
      statement: 'Half of what we agreed is missing from what was delivered to me.',
      now: CLAIMED,
    })

    expect(filed.status).toBe('AWAITING_COUNSELOR')
    expect((await prisma.coachProductOrder.findUniqueOrThrow({ where: { id: o.orderId } })).disputedAt).toEqual(CLAIMED)

    // The sweep runs long after the acceptance window: without the freeze it
    // would auto-accept this order and pay the coach.
    const stripe = {
      createCheckoutSession: jest.fn(),
      settledProcessorFee: jest.fn(async () => ({ status: 'settled', feeCents: 900, feeCurrency: 'usd', chargeAmountCents: 30_000, chargeCurrency: 'usd', feeRef: 'txn_1' })),
      createRefund: jest.fn(async () => ({ id: `re_${run}_${++n}` })),
      reverseTransfer: jest.fn(),
    } as unknown as import('@/lib/coach-products/orders').ProductSalesStripe
    await orders.runProductOrderSweep(stripe, { now: new Date(PAID.getTime() + 60 * DAY) })

    const after = await prisma.coachProductOrder.findUniqueOrThrow({ where: { id: o.orderId } })
    expect(after.status).toBe('DELIVERED')
    expect(after.transferredAt).toBeNull()
  })

  it('settles in the band between the two of them, and queues the refund', async () => {
    const o = await coachOrder()
    const filed = await fileClaim({
      surface: 'COACH_ORDER',
      surfaceId: o.orderId,
      buyerUserId: o.buyerUserId,
      claimType: 'QUALITY_SHORTFALL',
      requestedRefundBps: 8_000,
      statement: 'This is not what I asked for, and I would like most of it back.',
      now: CLAIMED,
    })
    await respondToClaim({
      claimId: filed.claimId,
      actorUserId: o.coachUserId,
      statement: 'I delivered what the brief asked, but I will meet you part of the way.',
      counterOfferBps: 4_000,
      now: CLAIMED,
    })
    await decideCounterOffer({ claimId: filed.claimId, actorUserId: o.buyerUserId, accept: true, now: CLAIMED })

    const claim = await claimOf(filed.claimId)
    expect(claim).toMatchObject({ status: 'RESOLVED', resolutionRefundBps: 4_000, settledBy: 'PARTIES' })
    const refund = await prisma.refundRequest.findFirstOrThrow({ where: { disputeClaimId: filed.claimId } })
    // 40% of the 30000 the buyer paid.
    expect(refund).toMatchObject({ surface: 'COACH_ORDER', refundBps: 4_000, refundCents: 12_000 })
  })

  it('refuses a second claim on the same order', async () => {
    const o = await coachOrder()
    const base = {
      surface: 'COACH_ORDER' as const,
      surfaceId: o.orderId,
      buyerUserId: o.buyerUserId,
      claimType: 'QUALITY_SHORTFALL' as const,
      requestedRefundBps: 5_000,
      statement: 'Something went wrong with this order and I want to raise it.',
      now: CLAIMED,
    }
    await fileClaim(base)
    await expect(fileClaim(base)).rejects.toMatchObject({ code: 'ALREADY_CLAIMED', status: 409 })
  })

  it('refuses a claim from anybody but the buyer', async () => {
    const o = await coachOrder()
    await expect(
      fileClaim({
        surface: 'COACH_ORDER',
        surfaceId: o.orderId,
        buyerUserId: o.coachUserId,
        claimType: 'QUALITY_SHORTFALL',
        requestedRefundBps: 5_000,
        statement: 'A seller trying to claim against their own order, which is not a thing.',
        now: CLAIMED,
      })
    ).rejects.toMatchObject({ code: 'NOT_YOURS', status: 404 })
  })

  it('refuses a claim raised long after delivery', async () => {
    const o = await coachOrder()
    await expect(
      fileClaim({
        surface: 'COACH_ORDER',
        surfaceId: o.orderId,
        buyerUserId: o.buyerUserId,
        claimType: 'QUALITY_SHORTFALL',
        requestedRefundBps: 5_000,
        statement: 'Raised months later, long after the window for a claim has closed.',
        now: new Date(PAID.getTime() + 60 * DAY),
      })
    ).rejects.toMatchObject({ code: 'NOT_CLAIMABLE', status: 409 })
  })
})

describe('a course purchase', () => {
  it('freezes the settlement sweep, so the coach is not credited mid-claim', async () => {
    const c = await courseSale()
    await fileClaim({
      surface: 'COURSE_SALE',
      surfaceId: c.saleId,
      buyerUserId: c.buyerUserId,
      claimType: 'SCOPE_FAILURE',
      requestedRefundBps: 10_000,
      statement: 'The course contents are not what the sales page described at all.',
      now: CLAIMED,
    })

    expect((await prisma.coachCourseSale.findUniqueOrThrow({ where: { id: c.saleId } })).disputedAt).toEqual(CLAIMED)

    const stripe = {
      createCheckoutSession: jest.fn(),
      settledProcessorFee: jest.fn(async () => ({ status: 'settled', feeCents: 300, feeCurrency: 'usd', chargeAmountCents: 10_000, chargeCurrency: 'usd', feeRef: 'txn_1' })),
      createRefund: jest.fn(),
      reverseTransfer: jest.fn(),
    } as unknown as import('@/lib/course-builder/sales').CourseSalesStripe
    const sales = require('@/lib/course-builder/sales') as typeof import('@/lib/course-builder/sales')
    await sales.settleDueCourseSales(stripe, { now: new Date(PAID.getTime() + 30 * DAY) })

    const after = await prisma.coachCourseSale.findUniqueOrThrow({ where: { id: c.saleId } })
    expect(after.status).toBe('PAID')
    expect(after.transferredAt).toBeNull()
  })
})

describe('a shop line', () => {
  /**
   * Resolution R4: MyVow is the seller on most shop lines, so there is nobody
   * for the buyer to negotiate with and the claim goes straight to staff.
   */
  it('goes straight to a reviewer, with no party stage', async () => {
    const s = await shopLine()
    const filed = await fileClaim({
      surface: 'SHOP_ITEM',
      surfaceId: s.orderItemId,
      buyerUserId: s.buyerUserId,
      claimType: 'SCOPE_FAILURE',
      requestedRefundBps: 10_000,
      statement: 'The file I downloaded is not the one the listing described.',
      now: CLAIMED,
    })
    expect(filed.status).toBe('AWAITING_REVIEW')
    expect(filed.replyDueAt).toBeNull()
  })

  /**
   * The shop is the one surface where the seller has already been credited by
   * the time anybody disputes, so the freeze is a HOLD against what they can
   * withdraw rather than a status on the sale.
   */
  it('holds the disputed amount out of what the seller can withdraw', async () => {
    const s = await shopLine()
    expect((await sellerBalance(s.sellerUserId, CLEARED)).availableCents).toBe(5_000)
    expect(await disputedHoldCents(s.sellerUserId)).toBe(0)

    await fileClaim({
      surface: 'SHOP_ITEM',
      surfaceId: s.orderItemId,
      buyerUserId: s.buyerUserId,
      claimType: 'SCOPE_FAILURE',
      requestedRefundBps: 10_000,
      statement: 'The item never arrived in a usable state and I want my money back.',
      now: CLAIMED,
    })

    expect(await disputedHoldCents(s.sellerUserId)).toBe(5_000)
    const balance = await sellerBalance(s.sellerUserId, CLEARED)
    // The ledger identity is untouched: a hold is not a transaction.
    expect(balance.availableCents).toBe(5_000)
    expect(balance.disputedHoldCents).toBe(5_000)
    expect(
      balance.availableCents + balance.pendingCents ===
        balance.lifetimeSalesCents - balance.refundedCents - balance.withdrawnCents - balance.adjustedCents - balance.spentCents
    ).toBe(true)
  })

  it('refuses a withdrawal of money a claim is holding, and says why', async () => {
    const s = await shopLine()
    // A payout account, because the withdrawal path checks that before it
    // reads any balance and this test is about the balance.
    await prisma.shopPayoutAccount.create({
      data: {
        userId: s.sellerUserId,
        stripeConnectAccountId: `acct_sf_${run}_${++n}`,
        payoutsEnabled: true,
        onboardedAt: PAID,
      },
    })
    await fileClaim({
      surface: 'SHOP_ITEM',
      surfaceId: s.orderItemId,
      buyerUserId: s.buyerUserId,
      claimType: 'SCOPE_FAILURE',
      requestedRefundBps: 10_000,
      statement: 'The item never arrived in a usable state and I want my money back.',
      now: CLAIMED,
    })

    await expect(
      requestWithdrawal(s.sellerUserId, 5_000, IN_WINDOW)
    ).rejects.toThrow(/held by an open claim|nothing available/i)
  })

  it('releases the hold when a reviewer decides no refund', async () => {
    const s = await shopLine()
    const admin = await makeUser()
    await prisma.user.update({ where: { id: admin }, data: { role: 'ADMIN' } })
    const filed = await fileClaim({
      surface: 'SHOP_ITEM',
      surfaceId: s.orderItemId,
      buyerUserId: s.buyerUserId,
      claimType: 'SCOPE_FAILURE',
      requestedRefundBps: 10_000,
      statement: 'The item never arrived in a usable state and I want my money back.',
      now: CLAIMED,
    })

    await resolveClaimAsAdmin({
      claimId: filed.claimId,
      adminUserId: admin,
      refundBps: 0,
      note: 'The download log shows the file was delivered and opened twice.',
      now: CLAIMED,
    })

    expect(await disputedHoldCents(s.sellerUserId)).toBe(0)
    const claim = await claimOf(filed.claimId)
    expect(claim).toMatchObject({ status: 'RESOLVED', settledBy: 'ADMIN', resolvedByUserId: admin })
  })
})

describe('a reviewer deciding an escalation', () => {
  it('queues the refund for a Friday rather than sending it now', async () => {
    const o = await coachOrder()
    const admin = await makeUser()
    await prisma.user.update({ where: { id: admin }, data: { role: 'ADMIN' } })
    const filed = await fileClaim({
      surface: 'COACH_ORDER',
      surfaceId: o.orderId,
      buyerUserId: o.buyerUserId,
      claimType: 'QUALITY_SHORTFALL',
      requestedRefundBps: 8_000,
      statement: 'Most of what I asked for is missing and we could not agree about it.',
      now: CLAIMED,
    })
    await respondToClaim({
      claimId: filed.claimId,
      actorUserId: o.coachUserId,
      statement: 'I delivered the brief as written and I do not accept the claim.',
      counterOfferBps: 3_000,
      now: CLAIMED,
    })
    await decideCounterOffer({ claimId: filed.claimId, actorUserId: o.buyerUserId, accept: false, now: CLAIMED })

    const decided = await resolveClaimAsAdmin({
      claimId: filed.claimId,
      adminUserId: admin,
      refundBps: 5_000,
      note: 'The brief and the delivery differ on two of the four items agreed.',
      now: CLAIMED,
    })

    expect(decided.refundBps).toBe(5_000)
    const refund = await prisma.refundRequest.findFirstOrThrow({ where: { disputeClaimId: filed.claimId } })
    expect(refund.status).toBe('AGREED')
    expect(refund.refundCents).toBe(15_000)
    expect((await claimOf(filed.claimId)).settledBy).toBe('ADMIN')
  })

  it('cannot reach into a claim the two parties are still settling', async () => {
    const o = await coachOrder()
    const admin = await makeUser()
    await prisma.user.update({ where: { id: admin }, data: { role: 'ADMIN' } })
    const filed = await fileClaim({
      surface: 'COACH_ORDER',
      surfaceId: o.orderId,
      buyerUserId: o.buyerUserId,
      claimType: 'QUALITY_SHORTFALL',
      requestedRefundBps: 5_000,
      statement: 'Something went wrong with this order and I have raised it with the coach.',
      now: CLAIMED,
    })

    await expect(
      resolveClaimAsAdmin({
        claimId: filed.claimId,
        adminUserId: admin,
        refundBps: 5_000,
        note: 'Reaching in while the two of them are still talking about it.',
        now: CLAIMED,
      })
    ).rejects.toMatchObject({ code: 'WRONG_STATE', status: 409 })
  })

  it('is bound by the band like everybody else', async () => {
    const s = await shopLine()
    const admin = await makeUser()
    await prisma.user.update({ where: { id: admin }, data: { role: 'ADMIN' } })
    const filed = await fileClaim({
      surface: 'SHOP_ITEM',
      surfaceId: s.orderItemId,
      buyerUserId: s.buyerUserId,
      claimType: 'SCOPE_FAILURE',
      requestedRefundBps: 10_000,
      statement: 'The item never arrived in a usable state and I want my money back.',
      now: CLAIMED,
    })

    await expect(
      resolveClaimAsAdmin({
        claimId: filed.claimId,
        adminUserId: admin,
        refundBps: 9_000,
        note: 'A figure that is not in the policy, which is exactly what is refused.',
        now: CLAIMED,
      })
    ).rejects.toThrow(/outside the policy/)
  })
})

describe('the claim type bounds, on every surface', () => {
  it('refuses a quality shortfall outside the band wherever it is filed', async () => {
    const c = await courseSale()
    await expect(
      fileClaim({
        surface: 'COURSE_SALE',
        surfaceId: c.saleId,
        buyerUserId: c.buyerUserId,
        claimType: 'QUALITY_SHORTFALL',
        requestedRefundBps: 9_000,
        statement: 'Asking for a figure the policy does not allow anybody to settle at.',
        now: CLAIMED,
      })
    ).rejects.toThrow(/outside the policy/)
    expect(await prisma.disputeClaim.count({ where: { surfaceId: c.saleId } })).toBe(0)
  })

  it('refuses a claim with no real statement', async () => {
    const c = await courseSale()
    await expect(
      fileClaim({
        surface: 'COURSE_SALE',
        surfaceId: c.saleId,
        buyerUserId: c.buyerUserId,
        claimType: 'SCOPE_FAILURE',
        requestedRefundBps: 10_000,
        statement: 'bad',
        now: CLAIMED,
      })
    ).rejects.toBeInstanceOf(ClaimRefused)
  })
})

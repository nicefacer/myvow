/**
 * @jest-environment node
 */

/**
 * Chargebacks on every surface against a real database (spec A2, Review Focus
 * 4): whoever the money came from bears the chargeback. A seller's sale debits
 * that seller's wallet, past zero if need be, and future earnings repay it; a
 * MyVow sale is MyVow's and writes no seller entry; a replayed dispute webhook
 * debits exactly once; a sale that was already refunded is not debited a
 * second time. Run `npm run test:db:reset` first.
 *
 * Every credit is dated at the fixed CREDITED instant and every assertion at
 * another fixed instant, so nothing here depends on the real clock.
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
process.env.NEXT_PUBLIC_APP_URL = 'https://myvow.test'

const notify = jest.fn()
jest.mock('@/lib/notifications/notify', () => ({ notify: (...a: unknown[]) => notify(...a) }))

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const {
  recordChargeback,
  reverseChargeback,
  recordEscrowChargeback,
  unfreezeEscrowForWonChargeback,
  settleEscrowForLostChargeback,
} = require('@/lib/money/chargeback') as typeof import('@/lib/money/chargeback')
const { sellerBalance } = require('@/lib/shop/ledger') as typeof import('@/lib/shop/ledger')
const shop = require('@/lib/shop/orders') as typeof import('@/lib/shop/orders')
const admin = require('@/lib/shop/admin-orders') as typeof import('@/lib/shop/admin-orders')
const sales = require('@/lib/course-builder/sales') as typeof import('@/lib/course-builder/sales')
const orders = require('@/lib/coach-products/orders') as typeof import('@/lib/coach-products/orders')
const { activePlatformFeeBps } = require('@/lib/escrow/ledger') as typeof import('@/lib/escrow/ledger')
const { walletBalance, payFromWallet, creditEarning, reverseEarning } = require('@/lib/wallet/wallet') as typeof import('@/lib/wallet/wallet')
const { shouldAutoRelease } = require('@/lib/escrow/state') as typeof import('@/lib/escrow/state')
/* eslint-enable @typescript-eslint/no-require-imports */
import type { EscrowStatusName } from '@/lib/escrow/state'

const CREDITED = new Date('2026-01-01T00:00:00Z')
const DISPUTED_AT = new Date('2026-01-10T00:00:00Z')
const INSIDE_WINDOW = new Date('2026-01-02T00:00:00Z')
const AFTER = new Date('2026-02-01T00:00:00Z')
const LATER = new Date('2026-03-01T00:00:00Z')
const DAY = 86_400_000

/**
 * The processor's dispute fee, which amendment M2 puts on the seller along
 * with the whole amount the network pulled. Spelled out here rather than
 * imported so the expectations are independent figures and not the
 * implementation's own: disputeFeeCents' default is the thing under test.
 */
const DISPUTE_FEE = 1_500
/** What MyVow lost on a dispute, and so what the seller bears. */
const loss = (disputeCents: number) => disputeCents + DISPUTE_FEE

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0

async function makeUser(role: 'MEMBER' | 'COACH' = 'MEMBER') {
  n += 1
  return (
    await prisma.user.create({
      data: { email: `cb-${n}-${run}@example.test`, firstName: 'U', lastName: `N${n}`, role },
      select: { id: true },
    })
  ).id
}

const dispute = (tag: string) => `dp_${tag}_${run}`
const chargebackRows = (disputeId: string) =>
  prisma.shopSellerLedgerEntry.findMany({
    where: { kind: 'CHARGEBACK', sourceRef: { startsWith: `chargeback:${disputeId}` } },
    orderBy: { sourceRef: 'asc' },
  })
const available = async (userId: string, at: Date = AFTER) => (await walletBalance(userId, at)).availableCents

beforeEach(() => {
  notify.mockReset()
})

beforeAll(async () => {
  const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (current_database !== TEST_DB) throw new Error(`Refusing to run against ${current_database}`)
})

afterAll(async () => {
  await prisma.$disconnect()
})

// ---------------------------------------------------------------------------
// Shop
// ---------------------------------------------------------------------------

async function makeProduct(opts: { sellerUserId?: string | null; price?: number } = {}) {
  n += 1
  return prisma.product.create({
    data: {
      name: `P ${n}`,
      slug: `cb-${n}-${run}`,
      description: 'd',
      category: 'Books',
      tags: '',
      images: '[]',
      price: opts.price ?? 50,
      status: 'PUBLISHED',
      sellerUserId: opts.sellerUserId ?? null,
      isPhysical: false,
      inventory: 0,
    },
    select: { id: true },
  })
}

/**
 * A paid shop order. `taxCents` is tax Stripe added ON TOP of the server's
 * price, exactly as a live checkout does: markShopOrderPaid asserts both
 * `amount_subtotal === totalCents` and `amount_total === totalCents + taxCents`,
 * so this fixture has to hand it the same two figures a real session carries.
 * It returns `chargedCents` -- what the buyer actually paid -- which is the
 * number a dispute is a fraction of.
 */
async function paidShopOrder(lines: { productId: string; quantity?: number }[], taxCents = 0) {
  const buyer = await makeUser()
  const { orderId } = await shop.startShopCheckout(
    {
      items: lines.map((l) => ({ productId: l.productId, quantity: l.quantity ?? 1 })),
      ownerUserId: buyer,
      paidByUserId: null,
      customerEmail: null,
      guestEmail: null,
      baseUrl: 'https://x.test',
      successPath: '/s',
      cancelPath: '/c',
    },
    { createCheckoutSession: jest.fn(async () => ({ id: `cs_${run}_${++n}`, url: 'https://x.test' })) }
  )
  const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } })
  await shop.markShopOrderPaid(
    {
      id: order.stripeCheckoutSessionId,
      metadata: { orderId },
      amount_subtotal: order.totalCents,
      amount_total: (order.totalCents as number) + taxCents,
      total_details: { amount_tax: taxCents },
      currency: 'usd',
      payment_status: 'paid',
      payment_intent: `pi_${orderId}`,
    } as never,
    CREDITED
  )
  return {
    orderId,
    paymentIntentId: `pi_${orderId}`,
    /** Pre-tax: products + shipping + the admin fee + the processing fee. */
    totalCents: order.totalCents as number,
    /** What the buyer paid, which is what Stripe raises a dispute against. */
    chargedCents: (order.totalCents as number) + taxCents,
  }
}

describe('a shop sale', () => {
  it('debits the seller who sold it, past zero once they have spent the money', async () => {
    const seller = await makeUser('COACH')
    const product = await makeProduct({ sellerUserId: seller })
    const sale = await paidShopOrder([{ productId: product.id }])
    expect(await available(seller)).toBe(5000)
    // The seller already used the money, so the debit has nothing left to take.
    expect(await payFromWallet(seller, 5000, 'Spent before the dispute', CREDITED)).toBe(true)

    const res = await recordChargeback(
      { paymentIntentId: sale.paymentIntentId, chargeId: null, amountCents: sale.totalCents, disputeId: dispute('a') },
      DISPUTED_AT
    )

    expect(res.matched).toBe('shop')
    // Amendment M2: the whole amount MyVow was debited, not the 5000 the
    // seller was credited. The buyer's charge carries MyVow's commission and
    // the processing fee on top of the line, and the network adds its dispute
    // fee, and all of it is the seller's.
    expect(await available(seller)).toBe(-loss(sale.totalCents))
    const [entry] = await chargebackRows(dispute('a'))
    expect(entry).toMatchObject({
      sellerUserId: seller,
      amountCents: -loss(sale.totalCents),
      sourceRef: `chargeback:${dispute('a')}`,
      availableAt: DISPUTED_AT,
    })
    // Strictly more than they ever earned on the sale, which is the point of
    // the rule and was the owner's decision with that consequence stated.
    expect(entry.amountCents).toBeLessThan(-5000)
  })

  /**
   * This pinned the opposite rule until amendment M2: a seller who still held
   * the money came out at zero, because they bore only their own share and
   * MyVow absorbed its commission and the dispute fee. The owner reversed it
   * -- "the seller must be debited the exact amount MyVow was debited" -- so
   * the same seller now ends up owing the difference.
   */
  it('leaves a seller who still holds the money owing MyVow the rest of its loss', async () => {
    const seller = await makeUser('COACH')
    const sale = await paidShopOrder([{ productId: (await makeProduct({ sellerUserId: seller })).id }])
    await recordChargeback({ paymentIntentId: sale.paymentIntentId, chargeId: null, amountCents: sale.totalCents, disputeId: dispute('b') }, DISPUTED_AT)
    expect(await available(seller)).toBe(5000 - loss(sale.totalCents))
    expect(await available(seller)).toBeLessThan(0)
  })

  it('debits once when the dispute webhook is replayed', async () => {
    const seller = await makeUser('COACH')
    const sale = await paidShopOrder([{ productId: (await makeProduct({ sellerUserId: seller })).id }])
    const input = { paymentIntentId: sale.paymentIntentId, chargeId: null, amountCents: sale.totalCents, disputeId: dispute('c') }
    await recordChargeback(input, DISPUTED_AT)
    const again = await recordChargeback(input, DISPUTED_AT)
    expect(again.matched).toBe('shop')
    expect(await prisma.shopSellerLedgerEntry.count({ where: { sourceRef: `chargeback:${dispute('c')}` } })).toBe(1)
    expect(await available(seller)).toBe(5000 - loss(sale.totalCents))
  })

  it('debits once when the same dispute is delivered twice at the same moment', async () => {
    const seller = await makeUser('COACH')
    const sale = await paidShopOrder([{ productId: (await makeProduct({ sellerUserId: seller })).id }])
    const input = { paymentIntentId: sale.paymentIntentId, chargeId: null, amountCents: sale.totalCents, disputeId: dispute('d') }
    await Promise.all([recordChargeback(input, DISPUTED_AT), recordChargeback(input, DISPUTED_AT)])
    expect(await chargebackRows(dispute('d'))).toHaveLength(1)
  })

  it('writes no seller entry for a MyVow sale', async () => {
    const sale = await paidShopOrder([{ productId: (await makeProduct()).id }])
    const res = await recordChargeback(
      { paymentIntentId: sale.paymentIntentId, chargeId: null, amountCents: sale.totalCents, disputeId: dispute('e') },
      DISPUTED_AT
    )
    expect(res.matched).toBe('platform')
    expect(await chargebackRows(dispute('e'))).toHaveLength(0)
  })

  it('takes nothing for a line that was already refunded, so the seller does not pay twice', async () => {
    const seller = await makeUser('COACH')
    const sale = await paidShopOrder([{ productId: (await makeProduct({ sellerUserId: seller })).id }])
    const item = await prisma.orderItem.findFirstOrThrow({ where: { orderId: sale.orderId } })
    await admin.refundLine(item.id, { createRefund: jest.fn(async () => ({ id: `re_${run}_${++n}` })) }, CREDITED)
    expect(await available(seller)).toBe(0)

    const res = await recordChargeback(
      { paymentIntentId: sale.paymentIntentId, chargeId: null, amountCents: sale.totalCents, disputeId: dispute('f') },
      DISPUTED_AT
    )

    expect(res.matched).toBe('shop')
    expect(await chargebackRows(dispute('f'))).toHaveLength(0)
    expect(await available(seller)).toBe(0)
  })

  it('debits each seller in a mixed cart for their own lines only, once each', async () => {
    const sellerA = await makeUser('COACH')
    const sellerB = await makeUser('COACH')
    const sale = await paidShopOrder([
      { productId: (await makeProduct({ sellerUserId: sellerA, price: 20 })).id },
      { productId: (await makeProduct({ sellerUserId: sellerB, price: 30 })).id, quantity: 2 },
      { productId: (await makeProduct({ price: 10 })).id },
    ])
    expect(await available(sellerA)).toBe(2000)
    expect(await available(sellerB)).toBe(6000)
    const input = { paymentIntentId: sale.paymentIntentId, chargeId: null, amountCents: sale.totalCents, disputeId: dispute('g') }
    await recordChargeback(input, DISPUTED_AT)
    await recordChargeback(input, DISPUTED_AT)

    const rows = await chargebackRows(dispute('g'))
    expect(rows).toHaveLength(2)
    // The loss is divided by line value, MyVow's own 1000 line included, so
    // MyVow keeps the fifth of it that its own goods caused and neither seller
    // is charged for them (amendment M2). Lines: 2000 + 6000 + 1000 = 9000.
    const total = loss(sale.totalCents)
    const shareA = Math.floor((2000 * total) / 9000)
    const shareB = Math.floor((6000 * total) / 9000)
    expect(rows.map((r) => `${r.sellerUserId}:${r.amountCents}`).sort()).toEqual(
      [`${sellerA}:${-shareA}`, `${sellerB}:${-shareB}`].sort()
    )
    // MyVow's own share of the loss stays with MyVow: the two debits together
    // are strictly less than the whole of it.
    expect(shareA + shareB).toBeLessThan(total)
    expect(await available(sellerA)).toBe(2000 - shareA)
    expect(await available(sellerB)).toBe(6000 - shareB)
  })

  /**
   * A partial dispute is divided by line value, so a seller in a cart with
   * MyVow's own goods bears the part of the loss their line caused and no
   * more. What they bear of that part is the whole of it -- the disputed
   * amount, the commission and fees loaded on it, and its share of the dispute
   * fee (amendment M2).
   */
  it('divides a partial dispute between the seller line and MyVow line that caused it', async () => {
    const seller = await makeUser('COACH')
    const sale = await paidShopOrder([
      { productId: (await makeProduct({ sellerUserId: seller, price: 20 })).id },
      { productId: (await makeProduct({ price: 80 })).id },
    ])
    const disputed = Math.floor(sale.chargedCents / 2)

    await recordChargeback({ paymentIntentId: sale.paymentIntentId, chargeId: null, amountCents: disputed, disputeId: dispute('h') }, DISPUTED_AT)

    const [entry] = await chargebackRows(dispute('h'))
    // Lines are 2000 and 8000, so a fifth of the loss is the seller's.
    expect(entry.amountCents).toBe(-Math.floor((2000 * loss(disputed)) / 10_000))
    // MyVow's own 8000 line keeps four fifths of it.
    expect(entry.amountCents).toBeGreaterThan(-loss(disputed))
  })

  /**
   * This case pinned the opposite rule twice over. First it took the whole
   * disputed amount from the seller; then proportioning limited them to their
   * share of it, with MyVow absorbing its commission and the dispute fee.
   * Amendment M2 reverses that second change: the seller bears what MyVow was
   * debited, which on a sole seller line is all of it -- and that is MORE than
   * the disputed amount, because the network's dispute fee comes on top.
   */
  it('takes the whole of MyVow loss from the only seller in the order, fee included', async () => {
    const seller = await makeUser('COACH')
    const sale = await paidShopOrder([{ productId: (await makeProduct({ sellerUserId: seller })).id }])
    expect(sale.totalCents).toBeGreaterThan(5000) // the fees are on top of the line

    await recordChargeback({ paymentIntentId: sale.paymentIntentId, chargeId: null, amountCents: 1200, disputeId: dispute('h2') }, DISPUTED_AT)

    const [entry] = await chargebackRows(dispute('h2'))
    expect(entry.amountCents).toBe(-loss(1200))
    // Strictly more than the disputed amount: the difference is the dispute fee.
    expect(entry.amountCents).toBeLessThan(-1200)
  })

  /**
   * The tax the buyer paid comes out of the seller too, because the network
   * pulls it with everything else and MyVow is debited for it.
   *
   * `Order.totalCents` is PRE-tax -- markShopOrderPaid asserts
   * `amount_subtotal === totalCents` and `amount_total === totalCents + taxCents`
   * against what Stripe actually charged -- so the tax reaches this code only
   * through the disputed amount, which is what the fixture disputes here. The
   * expectations are computed from the figures handed to the fixture and never
   * from the implementation's own, so this cannot agree with a wrong one.
   */
  it('leaves the seller bearing the tax the buyer paid, because the network took it', async () => {
    const seller = await makeUser('COACH')
    const TAX = 400
    const LINE = 5000
    const sale = await paidShopOrder([{ productId: (await makeProduct({ sellerUserId: seller, price: LINE / 100 })).id }], TAX)
    expect(sale.chargedCents).toBe(sale.totalCents + TAX)

    await recordChargeback(
      { paymentIntentId: sale.paymentIntentId, chargeId: null, amountCents: sale.chargedCents, disputeId: dispute('h4') },
      DISPUTED_AT
    )

    const [entry] = await chargebackRows(dispute('h4'))
    expect(entry.amountCents).toBe(-loss(sale.chargedCents))
    // The tax is really in there: the debit exceeds a tax-free charge's loss
    // by exactly the tax.
    expect(-entry.amountCents - loss(sale.totalCents)).toBe(TAX)
  })

  it('takes more than the credited share when the dispute is for the whole charge', async () => {
    const seller = await makeUser('COACH')
    const sale = await paidShopOrder([{ productId: (await makeProduct({ sellerUserId: seller, price: 20 })).id }])
    await recordChargeback(
      { paymentIntentId: sale.paymentIntentId, chargeId: null, amountCents: sale.chargedCents, disputeId: dispute('h3') },
      DISPUTED_AT
    )
    const [entry] = await chargebackRows(dispute('h3'))
    expect(entry.amountCents).toBe(-loss(sale.chargedCents))
    expect(entry.amountCents).toBeLessThan(-2000) // the 2000 they were credited
  })
})

// ---------------------------------------------------------------------------
// Courses
// ---------------------------------------------------------------------------

const GROSS = 10_000
const TAKE = 1_700
const FEE = 300 // 10000 - 1700 - 300 = 8000 to the coach

function courseStripe() {
  return {
    createCheckoutSession: jest.fn(),
    settledProcessorFee: jest.fn(async () => ({
      status: 'settled',
      feeCents: FEE,
      feeCurrency: 'usd',
      chargeAmountCents: GROSS,
      chargeCurrency: 'usd',
      feeRef: 'txn_1',
    })),
    createRefund: jest.fn(async () => ({ id: `re_${run}_${++n}` })),
    reverseTransfer: jest.fn(),
  } as unknown as import('@/lib/course-builder/sales').CourseSalesStripe
}

async function makeCourseSale(status: 'PAID' | 'TRANSFERRED' | 'REFUNDED' = 'PAID') {
  const coachUserId = await makeUser('COACH')
  n += 1
  const counselor = await prisma.counselor.create({
    data: {
      userId: coachUserId,
      providerType: 'PASTORAL_COACH',
      firstName: 'C',
      lastName: `N${n}`,
      emailAddress: `cb-c-${n}-${run}@test.invalid`,
      hourlyRateCents: 10_000,
      isApproved: true,
      approvedAt: CREDITED,
      payoutsEnabled: false,
    },
    select: { id: true },
  })
  const course = await prisma.coachCourse.create({
    data: { ownerUserId: coachUserId, slug: `cb-${n}-${run}`, title: 'A course', priceCents: GROSS, currency: 'USD' },
    select: { id: true },
  })
  const buyerUserId = await makeUser()
  const enrollment = await prisma.coachCourseEnrollment.create({
    data: { courseId: course.id, userId: buyerUserId, status: 'ACTIVE', enrolledAt: CREDITED },
    select: { id: true },
  })
  const sale = await prisma.coachCourseSale.create({
    data: {
      courseId: course.id,
      enrollmentId: enrollment.id,
      buyerUserId,
      counselorId: counselor.id,
      grossCents: GROSS,
      currency: 'USD',
      platformFeeBps: 1700,
      platformTakeCents: TAKE,
      status: 'PAID',
      paidAt: CREDITED,
      stripeCheckoutSessionId: `cs_sale_${n}_${run}`,
      stripePaymentIntentId: `pi_sale_${n}_${run}`,
    },
  })
  if (status !== 'PAID') await sales.settleCourseSale(sale.id, CREDITED, courseStripe())
  if (status === 'REFUNDED') {
    await sales.refundSale({ userId: 'admin-actor', role: 'ADMIN' } as never, sale.id, courseStripe(), CREDITED)
  }
  return { coachUserId, saleId: sale.id, paymentIntentId: sale.stripePaymentIntentId as string }
}

describe('a course sale', () => {
  /**
   * Amendment M2: the gross the network pulled -- MyVow's 1700 commission
   * included, which the coach never saw -- plus the dispute fee. The coach
   * was credited 8000 and bears 11500.
   */
  it('debits the coach the whole amount MyVow lost, and matches by payment intent', async () => {
    const s = await makeCourseSale('TRANSFERRED')
    expect(await available(s.coachUserId)).toBe(8000)
    const res = await recordChargeback({ paymentIntentId: s.paymentIntentId, chargeId: null, amountCents: GROSS, disputeId: dispute('i') }, INSIDE_WINDOW)
    expect(res.matched).toBe('course')
    const [entry] = await chargebackRows(dispute('i'))
    expect(entry).toMatchObject({ sellerUserId: s.coachUserId, amountCents: -loss(GROSS), sourceRef: `chargeback:${dispute('i')}` })
    // Still inside the clearing window, the debit matures with the credit it cancels.
    expect(entry.availableAt).toEqual(new Date(CREDITED.getTime() + 3 * DAY))
    expect(await available(s.coachUserId)).toBe(8000 - loss(GROSS))
  })

  it('goes negative when the coach has spent the money, and the next earning repays it', async () => {
    const s = await makeCourseSale('TRANSFERRED')
    expect(await payFromWallet(s.coachUserId, 8000, 'Spent', AFTER)).toBe(true)
    await recordChargeback({ paymentIntentId: s.paymentIntentId, chargeId: null, amountCents: GROSS, disputeId: dispute('j') }, AFTER)
    expect(await available(s.coachUserId)).toBe(-loss(GROSS))

    // The next earning, once it clears, pays the debt before anything is withdrawable.
    await prisma.$transaction((tx) =>
      creditEarning(tx, { userId: s.coachUserId, kind: 'SESSION_EARNING', amountCents: 5000, sourceRef: `cb-next-${run}-j`, note: 'Next earning', now: AFTER })
    )
    expect(await available(s.coachUserId, LATER)).toBe(5000 - loss(GROSS))
  })

  /**
   * A sale not yet released is debited the same whole loss. Its later credit
   * no longer nets the debit to zero -- it cannot, because the debit is bigger
   * than anything the release can credit -- so what is left is the coach owing
   * MyVow's commission and the dispute fee, which is what M2 intends.
   */
  it('debits the whole loss on a sale not yet released, so its later credit leaves the debt', async () => {
    const s = await makeCourseSale('PAID')
    const res = await recordChargeback({ paymentIntentId: s.paymentIntentId, chargeId: null, amountCents: GROSS, disputeId: dispute('k') }, DISPUTED_AT)
    expect(res.matched).toBe('course')
    const [entry] = await chargebackRows(dispute('k'))
    expect(entry.amountCents).toBe(-loss(GROSS))
    expect(entry.amountCents).toBeLessThan(-(GROSS - TAKE))
    expect(entry.availableAt).toEqual(DISPUTED_AT)
  })

  it('takes nothing from a sale that was already refunded', async () => {
    const s = await makeCourseSale('REFUNDED')
    const res = await recordChargeback({ paymentIntentId: s.paymentIntentId, chargeId: null, amountCents: GROSS, disputeId: dispute('l') }, DISPUTED_AT)
    expect(res.matched).toBe('course')
    expect(await chargebackRows(dispute('l'))).toHaveLength(0)
  })

  it('debits once when the dispute is replayed', async () => {
    const s = await makeCourseSale('TRANSFERRED')
    const input = { paymentIntentId: s.paymentIntentId, chargeId: null, amountCents: GROSS, disputeId: dispute('m') }
    await recordChargeback(input, DISPUTED_AT)
    await recordChargeback(input, DISPUTED_AT)
    expect(await chargebackRows(dispute('m'))).toHaveLength(1)
  })
})

// ---------------------------------------------------------------------------
// Coach product orders
// ---------------------------------------------------------------------------

const PRICE = 30_000
const ORDER_FEE = 900

function productStripe() {
  return {
    createCheckoutSession: jest.fn(async () => ({ id: `cs_${run}_${++n}`, url: 'https://checkout.stripe.test/c' })),
    settledProcessorFee: jest.fn(async () => ({
      status: 'settled',
      feeCents: ORDER_FEE,
      feeCurrency: 'usd',
      chargeAmountCents: PRICE,
      chargeCurrency: 'usd',
      feeRef: 'txn_1',
    })),
    createRefund: jest.fn(async () => ({ id: `re_${run}_${++n}` })),
    reverseTransfer: jest.fn(),
  } as unknown as import('@/lib/coach-products/orders').ProductSalesStripe
}

async function makeProductFixture() {
  const coachUserId = await makeUser('COACH')
  n += 1
  const counselor = await prisma.counselor.create({
    data: {
      userId: coachUserId,
      providerType: 'PASTORAL_COACH',
      firstName: 'C',
      lastName: `N${n}`,
      emailAddress: `cb-p-${n}-${run}@test.invalid`,
      hourlyRateCents: 10_000,
      isApproved: true,
      approvedAt: CREDITED,
      payoutsEnabled: true,
      stripeConnectAccountId: `acct_${run}_${n}`,
    },
    select: { id: true },
  })
  const profile = await prisma.coachProfile.create({
    data: { userId: coachUserId, handle: `cb-${n}-${run}`, displayName: 'Coach', title: 'T', about: 'a', isPublished: true, counselorId: counselor.id },
    select: { id: true },
  })
  const product = await prisma.coachProduct.create({
    data: {
      profileId: profile.id,
      slug: `cb-p-${n}-${run}`,
      productType: 'ONE_ON_ONE',
      title: 'An intensive',
      description: 'd',
      visibility: 'PUBLISHED',
      packages: { create: [{ tier: 'BASIC', name: 'Basic', priceCents: PRICE, currency: 'USD', deliveryDays: 5 }] },
    },
    select: { id: true, packages: { select: { id: true } } },
  })
  const buyerId = await makeUser()
  return { coachUserId, counselorId: counselor.id, productId: product.id, packageId: product.packages[0].id, buyerId }
}

async function paidProductOrder(stage: 'PAID' | 'RELEASED') {
  const f = await makeProductFixture()
  const purchasable = await orders.resolvePurchasable(f.productId, f.packageId, f.buyerId)
  const { orderId } = await orders.startProductCheckout({ purchasable, buyerUserId: f.buyerId, buyerEmail: 'b@example.test' }, productStripe())
  const row = await prisma.coachProductOrder.findUniqueOrThrow({ where: { id: orderId } })
  await orders.markOrderPaid({
    id: row.stripeCheckoutSessionId,
    metadata: { type: 'coach_product', orderId },
    amount_subtotal: PRICE,
    amount_total: PRICE,
    total_details: { amount_tax: 0, amount_discount: 0, amount_shipping: 0 },
    currency: 'usd',
    payment_status: 'paid',
    payment_intent: `pi_${orderId}`,
  } as never)
  if (stage === 'RELEASED') {
    expect(await orders.coachMove(orderId, f.coachUserId, 'start')).toBe('ok')
    expect(await orders.coachMove(orderId, f.coachUserId, 'deliver')).toBe('ok')
    expect(await orders.buyerMove(orderId, f.buyerId, 'accept', CREDITED)).toBe('ok')
    await orders.runProductOrderSweep(productStripe(), { now: new Date(CREDITED.getTime() + 8 * DAY) })
  }
  return { ...f, orderId, paymentIntentId: `pi_${orderId}` }
}

describe('a coach product order', () => {
  it('debits the coach the whole amount MyVow lost, and matches by payment intent', async () => {
    const o = await paidProductOrder('RELEASED')
    const row = await prisma.coachProductOrder.findUniqueOrThrow({ where: { id: o.orderId } })
    const payout = PRICE - Math.floor((PRICE * (await activePlatformFeeBps(o.counselorId))) / 10_000) - ORDER_FEE
    expect(row.coachPayoutCents).toBe(payout)
    expect(await available(o.coachUserId, LATER)).toBe(payout)

    const res = await recordChargeback({ paymentIntentId: o.paymentIntentId, chargeId: null, amountCents: PRICE, disputeId: dispute('n') }, LATER)
    expect(res.matched).toBe('coach-product')
    const [entry] = await chargebackRows(dispute('n'))
    // The price the buyer paid plus the dispute fee (amendment M2), not the
    // payout: MyVow's commission and the processor fee were part of what the
    // network pulled.
    expect(entry).toMatchObject({ sellerUserId: o.coachUserId, amountCents: -loss(PRICE), sourceRef: `chargeback:${dispute('n')}` })
    expect(await available(o.coachUserId, LATER)).toBe(payout - loss(PRICE))
  })

  it('debits the whole loss on an order not yet released', async () => {
    const o = await paidProductOrder('PAID')
    const take = Math.floor((PRICE * (await activePlatformFeeBps(o.counselorId))) / 10_000)
    const res = await recordChargeback({ paymentIntentId: o.paymentIntentId, chargeId: null, amountCents: PRICE, disputeId: dispute('o') }, DISPUTED_AT)
    expect(res.matched).toBe('coach-product')
    const [entry] = await chargebackRows(dispute('o'))
    expect(entry.amountCents).toBe(-loss(PRICE))
    expect(entry.amountCents).toBeLessThan(-(PRICE - take))
  })

  it('debits once when the dispute is replayed', async () => {
    const o = await paidProductOrder('RELEASED')
    const input = { paymentIntentId: o.paymentIntentId, chargeId: null, amountCents: PRICE, disputeId: dispute('p') }
    await recordChargeback(input, LATER)
    await recordChargeback(input, LATER)
    expect(await chargebackRows(dispute('p'))).toHaveLength(1)
  })

  it('takes nothing from an order that was already refunded', async () => {
    const o = await paidProductOrder('PAID')
    await orders.refundOrder(o.orderId, productStripe(), CREDITED)
    const res = await recordChargeback({ paymentIntentId: o.paymentIntentId, chargeId: null, amountCents: PRICE, disputeId: dispute('q') }, DISPUTED_AT)
    expect(res.matched).toBe('coach-product')
    expect(await chargebackRows(dispute('q'))).toHaveLength(0)
  })
})

// ---------------------------------------------------------------------------
// Escrow and no match
// ---------------------------------------------------------------------------

describe('counseling escrow and unknown payments', () => {
  /**
   * An escrow in a chosen state, optionally with the counselor's wallet already
   * credited the way a real release credits it (SESSION_EARNING at
   * `escrow:<id>`), dated at the fixed CREDITED instant.
   */
  async function escrowIn(
    ref: string,
    opts: {
      status?: 'HELD' | 'DISPUTED' | 'RELEASED' | 'PARTIALLY_REFUNDED'
      credited?: number
      /** What has already gone back to the client, as refundEscrow records it. */
      refunded?: number
      autoReleaseAt?: Date | null
      withAccount?: boolean
    } = {}
  ) {
    const status = opts.status ?? 'RELEASED'
    const subject = await prisma.user.create({
      data: { email: `cb-esc-${++n}-${run}@example.test`, firstName: 'U', lastName: `N${n}`, role: 'MEMBER' },
      select: { subjectId: true },
    })
    const coachUserId = opts.withAccount === false ? null : await makeUser('COACH')
    const counselor = await prisma.counselor.create({
      data: {
        userId: coachUserId,
        providerType: 'PASTORAL_COACH',
        firstName: 'C',
        lastName: `N${n}`,
        emailAddress: `cb-ei-${n}-${run}@test.invalid`,
        hourlyRateCents: 10_000,
        isApproved: true,
        payoutsEnabled: true,
      },
      select: { id: true },
    })
    const escrow = await prisma.escrowTransaction.create({
      data: {
        subjectId: subject.subjectId,
        counselorId: counselor.id,
        sourceCurrency: 'USD',
        targetCurrency: 'USD',
        grossAmountSourceCents: 10000,
        grossAmountTargetCents: 10000,
        platformFeeBps: 1700,
        platformTakeCents: 1700,
        counselorPayoutCents: 8300,
        counselorTransferCents: opts.credited ?? null,
        gatewayPaymentRef: ref,
        status,
        counselorCompletedAt: status === 'HELD' ? CREDITED : null,
        autoReleaseAt: opts.autoReleaseAt ?? null,
        refundedCents: opts.refunded ?? 0,
        refundedAt: opts.refunded ? CREDITED : null,
      },
      select: { id: true },
    })
    if (opts.credited && coachUserId) {
      await creditEarning(prisma, {
        userId: coachUserId,
        kind: 'SESSION_EARNING',
        amountCents: opts.credited,
        sourceRef: `escrow:${escrow.id}`,
        note: 'Session released from escrow',
        now: CREDITED,
      })
    }
    return { id: escrow.id, coachUserId }
  }

  const escrowOf = (id: string) => prisma.escrowTransaction.findUniqueOrThrow({ where: { id } })

  async function releasedEscrow(ref: string) {
    const subject = await prisma.user.create({
      data: { email: `cb-esc-${++n}-${run}@example.test`, firstName: 'U', lastName: `N${n}`, role: 'MEMBER' },
      select: { subjectId: true },
    })
    const coachUserId = await makeUser('COACH')
    const counselor = await prisma.counselor.create({
      data: {
        userId: coachUserId,
        providerType: 'PASTORAL_COACH',
        firstName: 'C',
        lastName: `N${n}`,
        emailAddress: `cb-e-${n}-${run}@test.invalid`,
        hourlyRateCents: 10_000,
        isApproved: true,
        payoutsEnabled: true,
      },
      select: { id: true },
    })
    return prisma.escrowTransaction.create({
      data: {
        subjectId: subject.subjectId,
        counselorId: counselor.id,
        sourceCurrency: 'USD',
        targetCurrency: 'USD',
        grossAmountSourceCents: 10000,
        grossAmountTargetCents: 10000,
        platformFeeBps: 1700,
        platformTakeCents: 1700,
        counselorPayoutCents: 8300,
        gatewayPaymentRef: ref,
        status: 'RELEASED',
      },
      select: { id: true },
    })
  }

  // This fixture records no wallet credit and no counselorTransferCents, which
  // is how a release looked before the wallet existed: the money left for the
  // counselor's bank by transfer. Amendment M2 debits them anyway -- RELEASED
  // means the money went to them, and MyVow was debited all of it -- where the
  // old proportional rule, which took back a credit's value, took nothing.
  it('still moves a released escrow to CHARGED_BACK, whether matched by payment intent or charge, and debits the counselor either way', async () => {
    const byIntent = await releasedEscrow(`pi_esc_${run}`)
    const byCharge = await releasedEscrow(`ch_esc_${run}`)

    expect((await recordChargeback({ paymentIntentId: `pi_esc_${run}`, chargeId: null, amountCents: 10000, disputeId: dispute('r') }, DISPUTED_AT)).matched).toBe('escrow')
    expect((await recordChargeback({ paymentIntentId: null, chargeId: `ch_esc_${run}`, amountCents: 10000, disputeId: dispute('s') }, DISPUTED_AT)).matched).toBe('escrow')

    expect((await prisma.escrowTransaction.findUniqueOrThrow({ where: { id: byIntent.id } })).status).toBe('CHARGED_BACK')
    expect((await prisma.escrowTransaction.findUniqueOrThrow({ where: { id: byCharge.id } })).status).toBe('CHARGED_BACK')
    expect((await chargebackRows(dispute('r')))[0].amountCents).toBe(-loss(10000))
    expect((await chargebackRows(dispute('s')))[0].amountCents).toBe(-loss(10000))
  })

  /**
   * Spec A2, as amendment M2 now reads it: whoever the money came from bears
   * the chargeback, and bears the whole of it. A released escrow credited the
   * counselor SESSION_EARNING in this same ledger, and the debit is the gross
   * the network pulled -- MyVow's 1700 commission included -- plus the dispute
   * fee, so it is larger than the 8300 they were credited.
   */
  it('debits the counselor of a released escrow the whole amount MyVow lost', async () => {
    const e = await escrowIn(`pi_esc_rel_${run}`, { status: 'RELEASED', credited: 8300 })
    expect(await available(e.coachUserId as string)).toBe(8300)

    const res = await recordChargeback(
      { paymentIntentId: `pi_esc_rel_${run}`, chargeId: null, amountCents: 10000, disputeId: dispute('esc1') },
      DISPUTED_AT
    )

    expect(res).toEqual({ matched: 'escrow', debited: 1 })
    expect((await escrowOf(e.id)).status).toBe('CHARGED_BACK')
    const [entry] = await chargebackRows(dispute('esc1'))
    expect(entry).toMatchObject({
      sellerUserId: e.coachUserId,
      amountCents: -loss(10000),
      disputedSaleRef: `escrow:${e.id}`,
      availableAt: DISPUTED_AT,
    })
    // Owing MyVow the commission they never received and the dispute fee.
    expect(await available(e.coachUserId as string)).toBe(8300 - loss(10000))
  })

  it('debits a partial dispute on a released escrow the whole of what that dispute cost', async () => {
    const e = await escrowIn(`pi_esc_part_${run}`, { status: 'RELEASED', credited: 8300 })
    await recordChargeback(
      { paymentIntentId: `pi_esc_part_${run}`, chargeId: null, amountCents: 5000, disputeId: dispute('esc2') },
      DISPUTED_AT
    )
    const [entry] = await chargebackRows(dispute('esc2'))
    expect(entry.amountCents).toBe(-loss(5000))
  })

  it('debits a partially refunded escrow the loss on what the client had not got back', async () => {
    // 6000 already refunded, so the network can only pull the other 4000.
    const e = await escrowIn(`pi_esc_pr_${run}`, { status: 'PARTIALLY_REFUNDED', credited: 4000, refunded: 6000 })
    const res = await recordChargeback(
      { paymentIntentId: `pi_esc_pr_${run}`, chargeId: null, amountCents: 4000, disputeId: dispute('esc3') },
      DISPUTED_AT
    )
    expect(res).toEqual({ matched: 'escrow', debited: 1 })
    expect((await escrowOf(e.id)).status).toBe('CHARGED_BACK')
    expect((await chargebackRows(dispute('esc3')))[0].amountCents).toBe(-loss(4000))
  })

  /**
   * The one guard kept from the proportional rule, and it is about double
   * recovery rather than about who bears the fee: an escrow whose whole value
   * has already gone back to the client is not charged again, however the
   * dispute arrives.
   */
  it('takes nothing where the client already had the whole charge back', async () => {
    const e = await escrowIn(`pi_esc_whole_${run}`, { status: 'PARTIALLY_REFUNDED', credited: 4000, refunded: 10000 })
    const res = await recordChargeback(
      { paymentIntentId: `pi_esc_whole_${run}`, chargeId: null, amountCents: 10000, disputeId: dispute('esc3b') },
      DISPUTED_AT
    )
    expect(res).toEqual({ matched: 'escrow', debited: 0 })
    expect((await escrowOf(e.id)).status).toBe('CHARGED_BACK')
    expect(await chargebackRows(dispute('esc3b'))).toHaveLength(0)
    expect(await available(e.coachUserId as string)).toBe(4000)
  })

  /**
   * The hole spec A2 forbids outright. A dispute filed inside the client's
   * 72-hour window used to match nothing at all: no ledger row, "no matching
   * sale" in the log, and the escrow then auto-released to the counselor on
   * schedule. Buyer refunded by the network, counselor paid, nothing recorded.
   * Nothing is debited -- the counselor holds no credit to take back -- but the
   * release is frozen the same way a client's own claim freezes it, so the
   * money cannot go out, and an administrator decides it.
   */
  it('freezes a held escrow so the release cron cannot pay it out', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    const e = await escrowIn(`pi_esc_held_${run}`, { status: 'HELD', autoReleaseAt: CREDITED })

    const res = await recordChargeback(
      { paymentIntentId: `pi_esc_held_${run}`, chargeId: null, amountCents: 10000, disputeId: dispute('esc4') },
      DISPUTED_AT
    )

    expect(res).toEqual({ matched: 'escrow', debited: 0 })
    const frozen = await escrowOf(e.id)
    expect(frozen.status).toBe('DISPUTED')
    expect(frozen.autoReleaseAt).toBeNull()
    // The two release paths both key on HELD, so neither can take it now.
    expect(shouldAutoRelease({ ...frozen, status: frozen.status as EscrowStatusName }, AFTER)).toBe(false)
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
    // Nothing was credited, so nothing is taken: the freeze is the remedy.
    expect(await chargebackRows(dispute('esc4'))).toHaveLength(0)
    const trail = await prisma.escrowAuditTrail.findMany({ where: { escrowId: e.id } })
    expect(trail.map((t) => t.triggeredByAction)).toContain('CHARGEBACK_RECEIVED')
  })

  it('matches an escrow a client has already disputed, and leaves it frozen', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    const e = await escrowIn(`pi_esc_disp_${run}`, { status: 'DISPUTED' })
    const res = await recordChargeback(
      { paymentIntentId: `pi_esc_disp_${run}`, chargeId: null, amountCents: 10000, disputeId: dispute('esc5') },
      DISPUTED_AT
    )
    warn.mockRestore()
    expect(res).toEqual({ matched: 'escrow', debited: 0 })
    const still = await escrowOf(e.id)
    expect(still.status).toBe('DISPUTED')
    expect(still.autoReleaseAt).toBeNull()
  })

  it('debits a released escrow once when the dispute webhook is replayed', async () => {
    const e = await escrowIn(`pi_esc_rep_${run}`, { status: 'RELEASED', credited: 8300 })
    const input = { paymentIntentId: `pi_esc_rep_${run}`, chargeId: null, amountCents: 10000, disputeId: dispute('esc6') }
    expect(await recordChargeback(input, DISPUTED_AT)).toEqual({ matched: 'escrow', debited: 1 })
    expect(await recordChargeback(input, DISPUTED_AT)).toEqual({ matched: 'escrow', debited: 0 })
    expect(await chargebackRows(dispute('esc6'))).toHaveLength(1)
    expect(await available(e.coachUserId as string)).toBe(8300 - loss(10000))
  })

  // All of it comes back, the dispute fee included: Stripe returns its fee on
  // a dispute the platform wins, so keeping it from the counselor would leave
  // MyVow holding money it was not out.
  it('gives a won dispute on a released escrow its money back', async () => {
    const e = await escrowIn(`pi_esc_won_${run}`, { status: 'RELEASED', credited: 8300 })
    await recordChargeback(
      { paymentIntentId: `pi_esc_won_${run}`, chargeId: null, amountCents: 10000, disputeId: dispute('esc7') },
      DISPUTED_AT
    )
    expect(await available(e.coachUserId as string)).toBe(8300 - loss(10000))
    expect(await reverseChargeback({ disputeId: dispute('esc7') }, LATER)).toEqual({ reversed: 1 })
    expect(await available(e.coachUserId as string, LATER)).toBe(8300)
  })

  it('still records the dispute, loudly, when the counselor has no MyVow account to debit', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined)
    const e = await escrowIn(`pi_esc_noacct_${run}`, { status: 'RELEASED', credited: 8300, withAccount: false })
    const res = await recordChargeback(
      { paymentIntentId: `pi_esc_noacct_${run}`, chargeId: null, amountCents: 10000, disputeId: dispute('esc8') },
      DISPUTED_AT
    )
    expect(res).toEqual({ matched: 'escrow', debited: 0 })
    expect((await escrowOf(e.id)).status).toBe('CHARGED_BACK')
    expect(log).toHaveBeenCalled()
    log.mockRestore()
  })

  /**
   * charge.dispute.created moves no money, so it must not freeze or debit
   * anything: its three states are unchanged.
   */
  it('leaves a held escrow alone on charge.dispute.created', async () => {
    const e = await escrowIn(`pi_esc_created_${run}`, { status: 'HELD', autoReleaseAt: CREDITED })
    expect(await recordEscrowChargeback({ paymentIntentId: `pi_esc_created_${run}`, chargeId: null })).toEqual({ matched: null })
    const untouched = await escrowOf(e.id)
    expect(untouched.status).toBe('HELD')
    expect(untouched.autoReleaseAt).toEqual(CREDITED)
  })

  it('still moves a released escrow to CHARGED_BACK on charge.dispute.created, and debits nobody', async () => {
    const e = await escrowIn(`pi_esc_created2_${run}`, { status: 'RELEASED', credited: 8300 })
    expect(await recordEscrowChargeback({ paymentIntentId: `pi_esc_created2_${run}`, chargeId: null })).toEqual({ matched: 'escrow' })
    expect((await escrowOf(e.id)).status).toBe('CHARGED_BACK')
    expect(await available(e.coachUserId as string)).toBe(8300)
  })

  it('reports an escrow match again on a replay instead of calling it unknown', async () => {
    await releasedEscrow(`pi_esc2_${run}`)
    const input = { paymentIntentId: `pi_esc2_${run}`, chargeId: null, amountCents: 10000, disputeId: dispute('t') }
    expect((await recordChargeback(input, DISPUTED_AT)).matched).toBe('escrow')
    expect((await recordChargeback(input, DISPUTED_AT)).matched).toBe('escrow')
  })

  it('reports no match for a payment that is not ours', async () => {
    const res = await recordChargeback({ paymentIntentId: `pi_none_${run}`, chargeId: `ch_none_${run}`, amountCents: 5000, disputeId: dispute('u') }, DISPUTED_AT)
    expect(res.matched).toBeNull()
    expect(await chargebackRows(dispute('u'))).toHaveLength(0)
  })

  it('reports no match when the dispute carries no payment reference at all', async () => {
    const res = await recordChargeback({ paymentIntentId: null, chargeId: null, amountCents: 5000, disputeId: dispute('v') }, DISPUTED_AT)
    expect(res.matched).toBeNull()
  })

  it('refuses an amount that is not a positive whole number of cents', async () => {
    await expect(recordChargeback({ paymentIntentId: 'pi_x', chargeId: null, amountCents: 0, disputeId: dispute('w') })).rejects.toThrow(/amount/i)
    await expect(recordChargeback({ paymentIntentId: 'pi_x', chargeId: null, amountCents: 12.5, disputeId: dispute('w') })).rejects.toThrow(/amount/i)
  })

  // -------------------------------------------------------------------------
  // The freeze has to be recorded on the row, and it has to have a way out
  // -------------------------------------------------------------------------

  /**
   * A frozen escrow reads DISPUTED, which is also exactly what a client's own
   * claim sets. Without a marker on the row nothing distinguishes "the client
   * complained to us" from "the bank already took the money", so neither an
   * administrator nor the card network's own later decision can find it.
   */
  describe('the marker the freeze leaves on the escrow', () => {
    it('records the dispute, the moment, and the release window it cleared', async () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
      const e = await escrowIn(`pi_mk_held_${run}`, { status: 'HELD', autoReleaseAt: INSIDE_WINDOW })
      await recordChargeback(
        { paymentIntentId: `pi_mk_held_${run}`, chargeId: null, amountCents: 10000, disputeId: dispute('mk1') },
        DISPUTED_AT
      )
      warn.mockRestore()

      const frozen = await escrowOf(e.id)
      expect(frozen.status).toBe('DISPUTED')
      expect(frozen.autoReleaseAt).toBeNull()
      expect(frozen.chargebackAt).toEqual(DISPUTED_AT)
      expect(frozen.chargebackDisputeId).toBe(dispute('mk1'))
      // Kept because autoReleaseAt cannot be recomputed: a booking's is the
      // counselor's delivery plus the client window, a retainer's is its
      // period end.
      expect(frozen.chargebackFrozenAutoReleaseAt).toEqual(INSIDE_WINDOW)
    })

    /**
     * The case that recorded nothing at all before: the client had already
     * filed a claim, so the escrow was DISPUTED and the status move is a
     * no-op. The marker still has to land, or the chargeback is invisible on
     * the very row an administrator is about to decide.
     */
    it('records the marker on an escrow a client had already disputed, where the status does not change', async () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
      const e = await escrowIn(`pi_mk_disp_${run}`, { status: 'DISPUTED' })
      const res = await recordChargeback(
        { paymentIntentId: `pi_mk_disp_${run}`, chargeId: null, amountCents: 10000, disputeId: dispute('mk2') },
        DISPUTED_AT
      )
      warn.mockRestore()

      expect(res).toEqual({ matched: 'escrow', debited: 0 })
      const still = await escrowOf(e.id)
      expect(still.status).toBe('DISPUTED')
      expect(still.chargebackAt).toEqual(DISPUTED_AT)
      expect(still.chargebackDisputeId).toBe(dispute('mk2'))
    })

    it('does not overwrite the first dispute when a second delivery arrives', async () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
      const e = await escrowIn(`pi_mk_rep_${run}`, { status: 'HELD', autoReleaseAt: INSIDE_WINDOW })
      const input = { paymentIntentId: `pi_mk_rep_${run}`, chargeId: null, amountCents: 10000, disputeId: dispute('mk3') }
      await recordChargeback(input, DISPUTED_AT)
      await recordChargeback(input, AFTER)
      warn.mockRestore()

      const frozen = await escrowOf(e.id)
      expect(frozen.chargebackAt).toEqual(DISPUTED_AT)
      expect(frozen.chargebackDisputeId).toBe(dispute('mk3'))
      expect(frozen.chargebackFrozenAutoReleaseAt).toEqual(INSIDE_WINDOW)
    })

    it('leaves no marker on a released escrow, where the counselor was debited instead', async () => {
      const e = await escrowIn(`pi_mk_rel_${run}`, { status: 'RELEASED', credited: 8300 })
      await recordChargeback(
        { paymentIntentId: `pi_mk_rel_${run}`, chargeId: null, amountCents: 10000, disputeId: dispute('mk4') },
        DISPUTED_AT
      )
      const after = await escrowOf(e.id)
      expect(after.status).toBe('CHARGED_BACK')
      expect(after.chargebackAt).toBeNull()
    })
  })

  /**
   * How a frozen escrow gets out. Not an administrator's decision: the money
   * is with the card network, so the network's own outcome decides it.
   */
  describe('the card network decides a frozen escrow', () => {
    /** A frozen escrow, by the real freeze path. */
    async function freeze(tag: string, opts: { autoReleaseAt?: Date | null; status?: 'HELD' | 'DISPUTED' } = {}) {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
      const ref = `pi_fz_${tag}_${run}`
      const e = await escrowIn(ref, {
        status: opts.status ?? 'HELD',
        autoReleaseAt: opts.autoReleaseAt === undefined ? INSIDE_WINDOW : opts.autoReleaseAt,
      })
      await recordChargeback({ paymentIntentId: ref, chargeId: null, amountCents: 10000, disputeId: dispute(tag) }, DISPUTED_AT)
      warn.mockRestore()
      return e
    }

    /**
     * An opaque sealed statement. Never decrypted here: what a client writes
     * about counseling is PHI, and this test only needs the claim to exist.
     */
    async function claimOn(
      escrowId: string,
      status: 'AWAITING_COUNSELOR' | 'AWAITING_CLIENT' | 'AWAITING_REVIEW' | 'RESOLVED' | 'WITHDRAWN'
    ) {
      await prisma.disputeClaim.create({
        data: {
          escrowId,
          surfaceId: escrowId,
          claimType: 'QUALITY_SHORTFALL',
          requestedRefundBps: 5000,
          encryptedClientStatement: Buffer.from('sealed'),
          counselorReplyDueAt: AFTER,
          status,
        },
      })
    }

    it('returns a won dispute with no claim to HELD, with the release window it had', async () => {
      const e = await freeze('won1')

      expect(await unfreezeEscrowForWonChargeback({ disputeId: dispute('won1') })).toEqual({
        unfrozen: 1,
        keptDisputed: 0,
      })

      const back = await escrowOf(e.id)
      expect(back.status).toBe('HELD')
      expect(back.autoReleaseAt).toEqual(INSIDE_WINDOW)
      expect(back.chargebackAt).toBeNull()
      expect(back.chargebackDisputeId).toBeNull()
      expect(back.chargebackFrozenAutoReleaseAt).toBeNull()
      // The point of going back to HELD: the ordinary release path works again.
      expect(shouldAutoRelease({ ...back, status: back.status as EscrowStatusName }, AFTER)).toBe(true)
      const trail = await prisma.escrowAuditTrail.findMany({ where: { escrowId: e.id }, orderBy: { recordedAt: 'asc' } })
      expect(trail.map((t) => t.triggeredByAction)).toContain('CHARGEBACK_REVERSED')
      expect(trail[trail.length - 1].newStatus).toBe('HELD')
    })

    it('leaves a won dispute DISPUTED when the client also has an open claim, and only clears the marker', async () => {
      // Every open state, AWAITING_CLIENT included: a claim waiting on the
      // BUYER is as live as one waiting on the seller, and unfreezing under it
      // would let the window run out while they were still deciding.
      for (const status of ['AWAITING_COUNSELOR', 'AWAITING_CLIENT', 'AWAITING_REVIEW'] as const) {
        const e = await freeze(`wonc_${status}`)
        await claimOn(e.id, status)

        expect(await unfreezeEscrowForWonChargeback({ disputeId: dispute(`wonc_${status}`) })).toEqual({
          unfrozen: 0,
          keptDisputed: 1,
        })

        const still = await escrowOf(e.id)
        // Unfreezing would clobber a live claim: the claim's own freeze stands.
        expect(still.status).toBe('DISPUTED')
        expect(still.autoReleaseAt).toBeNull()
        // But the chargeback is over, so the administrator deciding the claim
        // can move money again.
        expect(still.chargebackAt).toBeNull()
        expect(still.chargebackDisputeId).toBeNull()
      }
    })

    it.each(['RESOLVED', 'WITHDRAWN'] as const)('treats a %s claim as closed and returns the escrow to HELD', async (status) => {
      const e = await freeze(`wonr_${status}`)
      await claimOn(e.id, status)

      expect(await unfreezeEscrowForWonChargeback({ disputeId: dispute(`wonr_${status}`) })).toEqual({
        unfrozen: 1,
        keptDisputed: 0,
      })
      expect((await escrowOf(e.id)).status).toBe('HELD')
    })

    it('closes a lost dispute as CHARGED_BACK, and keeps the marker as the record of the loss', async () => {
      const e = await freeze('lost1')

      expect(await settleEscrowForLostChargeback({ disputeId: dispute('lost1') })).toEqual({ chargedBack: 1 })

      const closed = await escrowOf(e.id)
      expect(closed.status).toBe('CHARGED_BACK')
      expect(closed.chargebackDisputeId).toBe(dispute('lost1'))
      const trail = await prisma.escrowAuditTrail.findMany({ where: { escrowId: e.id }, orderBy: { recordedAt: 'asc' } })
      expect(trail[trail.length - 1]).toMatchObject({ newStatus: 'CHARGED_BACK', actorClass: 'SYSTEM' })
    })

    it('closes a lost dispute even when the client had a claim open: the money is gone either way', async () => {
      const e = await freeze('lost2')
      await claimOn(e.id, 'AWAITING_REVIEW')
      expect(await settleEscrowForLostChargeback({ disputeId: dispute('lost2') })).toEqual({ chargedBack: 1 })
      expect((await escrowOf(e.id)).status).toBe('CHARGED_BACK')
    })

    it('is idempotent: a replayed outcome changes nothing and reports nothing new', async () => {
      const won = await freeze('won2')
      expect(await unfreezeEscrowForWonChargeback({ disputeId: dispute('won2') })).toEqual({ unfrozen: 1, keptDisputed: 0 })
      expect(await unfreezeEscrowForWonChargeback({ disputeId: dispute('won2') })).toEqual({ unfrozen: 0, keptDisputed: 0 })
      expect((await escrowOf(won.id)).status).toBe('HELD')

      const lost = await freeze('lost3')
      expect(await settleEscrowForLostChargeback({ disputeId: dispute('lost3') })).toEqual({ chargedBack: 1 })
      expect(await settleEscrowForLostChargeback({ disputeId: dispute('lost3') })).toEqual({ chargedBack: 0 })
      expect((await escrowOf(lost.id)).status).toBe('CHARGED_BACK')
    })

    it('does nothing for a dispute that froze no escrow', async () => {
      expect(await unfreezeEscrowForWonChargeback({ disputeId: dispute('nothing') })).toEqual({ unfrozen: 0, keptDisputed: 0 })
      expect(await settleEscrowForLostChargeback({ disputeId: dispute('nothing') })).toEqual({ chargedBack: 0 })
    })

    it('never reopens an escrow a lost dispute already closed', async () => {
      const e = await freeze('wonlost')
      await settleEscrowForLostChargeback({ disputeId: dispute('wonlost') })
      // A late or out-of-order win on a dispute already closed as lost must not
      // resurrect a terminal escrow -- and must not throw at the webhook either.
      const info = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
      expect(await unfreezeEscrowForWonChargeback({ disputeId: dispute('wonlost') })).toEqual({ unfrozen: 0, keptDisputed: 0 })
      info.mockRestore()
      expect((await escrowOf(e.id)).status).toBe('CHARGED_BACK')
    })

    it('does not touch another dispute whose id starts the same way', async () => {
      const mine = await freeze('1')
      const other = await freeze('10')
      await unfreezeEscrowForWonChargeback({ disputeId: dispute('1') })
      expect((await escrowOf(mine.id)).status).toBe('HELD')
      expect((await escrowOf(other.id)).status).toBe('DISPUTED')
      expect((await escrowOf(other.id)).chargebackAt).not.toBeNull()
    })
  })
})

// ---------------------------------------------------------------------------
// A refund and a chargeback on the same sale are one transaction, debited once
// ---------------------------------------------------------------------------

const adminActor = { userId: 'admin-actor', role: 'ADMIN' as const }
const sumFor = async (userId: string, kinds: string[]) =>
  (
    await prisma.shopSellerLedgerEntry.aggregate({
      where: { sellerUserId: userId, kind: { in: kinds as never } },
      _sum: { amountCents: true },
    })
  )._sum.amountCents ?? 0

describe('a refund and a chargeback on the same sale', () => {
  it('a refund after the chargeback does not debit the coach a second time (course)', async () => {
    const s = await makeCourseSale('TRANSFERRED')
    await recordChargeback({ paymentIntentId: s.paymentIntentId, chargeId: null, amountCents: GROSS, disputeId: dispute('r1') }, DISPUTED_AT)
    expect(await available(s.coachUserId)).toBe(8000 - loss(GROSS))

    await sales.refundSale(adminActor as never, s.saleId, courseStripe(), DISPUTED_AT)

    expect(await sumFor(s.coachUserId, ['EARNING_REVERSAL'])).toBe(0)
    expect(await available(s.coachUserId)).toBe(8000 - loss(GROSS))
  })

  it('a refund after the chargeback does not debit the coach a second time (coach product)', async () => {
    const o = await paidProductOrder('RELEASED')
    const payout = PRICE - Math.floor((PRICE * (await activePlatformFeeBps(o.counselorId))) / 10_000) - ORDER_FEE
    await recordChargeback({ paymentIntentId: o.paymentIntentId, chargeId: null, amountCents: PRICE, disputeId: dispute('r2') }, LATER)
    expect(await available(o.coachUserId, LATER)).toBe(payout - loss(PRICE))

    await orders.refundOrder(o.orderId, productStripe(), LATER)

    expect(await sumFor(o.coachUserId, ['EARNING_REVERSAL'])).toBe(0)
    expect(await available(o.coachUserId, LATER)).toBe(payout - loss(PRICE))
  })

  it('a refund after the chargeback does not debit the seller a second time (shop line)', async () => {
    const seller = await makeUser('COACH')
    const sale = await paidShopOrder([{ productId: (await makeProduct({ sellerUserId: seller })).id }])
    await recordChargeback({ paymentIntentId: sale.paymentIntentId, chargeId: null, amountCents: sale.totalCents, disputeId: dispute('r3') }, DISPUTED_AT)
    const item = await prisma.orderItem.findFirstOrThrow({ where: { orderId: sale.orderId } })

    await admin.refundLine(item.id, { createRefund: jest.fn(async () => ({ id: `re_${run}_${++n}` })) }, DISPUTED_AT)

    expect(await sumFor(seller, ['REFUND'])).toBe(0)
    expect(await available(seller)).toBe(5000 - loss(sale.totalCents))
    // The line is still recorded as refunded.
    expect((await prisma.orderItem.findUniqueOrThrow({ where: { id: item.id } })).refundedAt).not.toBeNull()
  })

  it('a chargeback sees a refund whose reversal is written but whose sale has not flipped yet', async () => {
    const s = await makeCourseSale('TRANSFERRED')
    // refundSale reverses the coach first and flips the sale afterwards; stop in between.
    await reverseEarning({ userId: s.coachUserId, amountCents: 8000, sourceRef: `course-sale:${s.saleId}`, note: 'Course purchase refunded', now: CREDITED })
    expect((await prisma.coachCourseSale.findUniqueOrThrow({ where: { id: s.saleId } })).status).toBe('TRANSFERRED')

    await recordChargeback({ paymentIntentId: s.paymentIntentId, chargeId: null, amountCents: GROSS, disputeId: dispute('r4') }, DISPUTED_AT)

    expect(await chargebackRows(dispute('r4'))).toHaveLength(0)
    expect(await available(s.coachUserId)).toBe(0)
  })

  it('debits a released course sale exactly once when the refund and the dispute arrive together', async () => {
    for (let i = 0; i < 6; i += 1) {
      const s = await makeCourseSale('TRANSFERRED')
      const results = await Promise.allSettled([
        sales.refundSale(adminActor as never, s.saleId, courseStripe(), DISPUTED_AT),
        recordChargeback({ paymentIntentId: s.paymentIntentId, chargeId: null, amountCents: GROSS, disputeId: dispute(`race${i}`) }, DISPUTED_AT),
      ])
      expect(results.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled'])
      // Whichever got there first decides the figure, and only one of them
      // writes: the refund takes back the 8000 the coach was credited, the
      // chargeback takes MyVow's whole loss (amendment M2). Never both, which
      // would be 19500 for one sale.
      const taken = await sumFor(s.coachUserId, ['EARNING_REVERSAL', 'CHARGEBACK'])
      expect([-8000, -loss(GROSS)]).toContain(taken)
      expect(await available(s.coachUserId)).toBe(8000 + taken)
    }
  })
})

// ---------------------------------------------------------------------------
// A won dispute gives the debit back
// ---------------------------------------------------------------------------

describe('a dispute the platform wins', () => {
  it('returns exactly what was debited, once, on the same terms (course)', async () => {
    const s = await makeCourseSale('TRANSFERRED')
    await recordChargeback({ paymentIntentId: s.paymentIntentId, chargeId: null, amountCents: GROSS, disputeId: dispute('w1') }, DISPUTED_AT)
    expect(await available(s.coachUserId)).toBe(8000 - loss(GROSS))

    const res = await reverseChargeback({ disputeId: dispute('w1') }, AFTER)
    await reverseChargeback({ disputeId: dispute('w1') }, AFTER)

    expect(res.reversed).toBe(1)
    const rows = await prisma.shopSellerLedgerEntry.findMany({ where: { kind: 'CHARGEBACK_REVERSAL', sourceRef: `chargeback-reversal:${dispute('w1')}` } })
    expect(rows).toHaveLength(1)
    // Everything the debit took, the dispute fee included: Stripe returns its
    // fee on a dispute the platform wins.
    expect(rows[0]).toMatchObject({ sellerUserId: s.coachUserId, amountCents: loss(GROSS), availableAt: AFTER })
    expect(await available(s.coachUserId)).toBe(8000)
  })

  it('returns each seller in a mixed cart their own amount, once', async () => {
    const sellerA = await makeUser('COACH')
    const sellerB = await makeUser('COACH')
    const sale = await paidShopOrder([
      { productId: (await makeProduct({ sellerUserId: sellerA, price: 20 })).id },
      { productId: (await makeProduct({ sellerUserId: sellerB, price: 30 })).id, quantity: 2 },
    ])
    await recordChargeback({ paymentIntentId: sale.paymentIntentId, chargeId: null, amountCents: sale.totalCents, disputeId: dispute('w2') }, DISPUTED_AT)
    // Lines of 2000 and 6000, so a quarter and three quarters of the loss.
    const total = loss(sale.totalCents)
    expect(await available(sellerA)).toBe(2000 - Math.floor((2000 * total) / 8000))
    expect(await available(sellerB)).toBe(6000 - Math.floor((6000 * total) / 8000))

    await reverseChargeback({ disputeId: dispute('w2') }, AFTER)
    await reverseChargeback({ disputeId: dispute('w2') }, AFTER)

    expect(await available(sellerA)).toBe(2000)
    expect(await available(sellerB)).toBe(6000)
  })

  it('returns a coach product debit too, and tells the seller', async () => {
    const o = await paidProductOrder('RELEASED')
    await recordChargeback({ paymentIntentId: o.paymentIntentId, chargeId: null, amountCents: PRICE, disputeId: dispute('w3') }, LATER)
    notify.mockClear()
    await reverseChargeback({ disputeId: dispute('w3') }, LATER)
    expect(await available(o.coachUserId, LATER)).toBeGreaterThan(0)
    expect(notify).toHaveBeenCalledTimes(1)
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ userId: o.coachUserId, category: 'earnings' }))
  })

  it('does nothing for a dispute that never debited anyone', async () => {
    const sale = await paidShopOrder([{ productId: (await makeProduct()).id }])
    await recordChargeback({ paymentIntentId: sale.paymentIntentId, chargeId: null, amountCents: sale.totalCents, disputeId: dispute('w4') }, DISPUTED_AT)
    expect((await reverseChargeback({ disputeId: dispute('w4') }, AFTER)).reversed).toBe(0)
    expect((await reverseChargeback({ disputeId: dispute('w-unknown') }, AFTER)).reversed).toBe(0)
  })

  it('does not mistake one dispute for another whose id starts the same way', async () => {
    const a = await makeCourseSale('TRANSFERRED')
    const b = await makeCourseSale('TRANSFERRED')
    await recordChargeback({ paymentIntentId: a.paymentIntentId, chargeId: null, amountCents: GROSS, disputeId: dispute('w5') }, DISPUTED_AT)
    await recordChargeback({ paymentIntentId: b.paymentIntentId, chargeId: null, amountCents: GROSS, disputeId: `${dispute('w5')}9` }, DISPUTED_AT)
    await reverseChargeback({ disputeId: dispute('w5') }, AFTER)
    expect(await available(a.coachUserId)).toBe(8000)
    expect(await available(b.coachUserId)).toBe(8000 - loss(GROSS))
  })
})

// ---------------------------------------------------------------------------
// The balance breakdown accounts for chargebacks
// ---------------------------------------------------------------------------

describe('the seller balance breakdown', () => {
  const identityHolds = (b: Awaited<ReturnType<typeof sellerBalance>>) =>
    b.availableCents + b.pendingCents === b.lifetimeSalesCents - b.refundedCents - b.withdrawnCents - b.adjustedCents - b.spentCents

  it('counts a chargeback with refunds, and a won dispute takes it back out', async () => {
    const seller = await makeUser('COACH')
    const sale = await paidShopOrder([{ productId: (await makeProduct({ sellerUserId: seller })).id }])
    expect(identityHolds(await sellerBalance(seller, AFTER))).toBe(true)

    await recordChargeback({ paymentIntentId: sale.paymentIntentId, chargeId: null, amountCents: sale.totalCents, disputeId: dispute('b1') }, DISPUTED_AT)
    const after = await sellerBalance(seller, AFTER)
    expect(after).toMatchObject({
      availableCents: 5000 - loss(sale.totalCents),
      lifetimeSalesCents: 5000,
      refundedCents: loss(sale.totalCents),
    })
    expect(identityHolds(after)).toBe(true)

    await reverseChargeback({ disputeId: dispute('b1') }, AFTER)
    const won = await sellerBalance(seller, AFTER)
    expect(won).toMatchObject({ availableCents: 5000, refundedCents: 0 })
    expect(identityHolds(won)).toBe(true)
  })

  it('holds when the chargeback takes the wallet below zero', async () => {
    const s = await makeCourseSale('TRANSFERRED')
    await payFromWallet(s.coachUserId, 8000, 'Spent', AFTER)
    await recordChargeback({ paymentIntentId: s.paymentIntentId, chargeId: null, amountCents: GROSS, disputeId: dispute('b2') }, AFTER)
    const b = await sellerBalance(s.coachUserId, AFTER)
    expect(b.availableCents).toBe(-loss(GROSS))
    expect(identityHolds(b)).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// A dispute for less than the sale takes proportionally less
// ---------------------------------------------------------------------------

describe('a partial dispute', () => {
  // The seller bears what the dispute cost MyVow, so a partial dispute costs
  // them the part that was pulled plus the fee -- and the release state of the
  // sale no longer changes the figure, because the figure is no longer their
  // credit.
  it('takes what was pulled plus the fee on a course sale', async () => {
    const s = await makeCourseSale('TRANSFERRED')
    await recordChargeback({ paymentIntentId: s.paymentIntentId, chargeId: null, amountCents: 5000, disputeId: dispute('p1') }, DISPUTED_AT)
    const [entry] = await chargebackRows(dispute('p1'))
    expect(entry.amountCents).toBe(-loss(5000))
  })

  it('takes the same on a sale not yet released', async () => {
    const s = await makeCourseSale('PAID')
    await recordChargeback({ paymentIntentId: s.paymentIntentId, chargeId: null, amountCents: 5000, disputeId: dispute('p2') }, DISPUTED_AT)
    const [entry] = await chargebackRows(dispute('p2'))
    expect(entry.amountCents).toBe(-loss(5000))
  })

  it('takes it the same way on a coach product order', async () => {
    const o = await paidProductOrder('RELEASED')
    await recordChargeback({ paymentIntentId: o.paymentIntentId, chargeId: null, amountCents: PRICE / 2, disputeId: dispute('p3') }, LATER)
    const [entry] = await chargebackRows(dispute('p3'))
    expect(entry.amountCents).toBe(-loss(PRICE / 2))
  })

  /**
   * A network cannot pull back more than it took, so a disputed amount above
   * the sale is a wrong figure -- and a wrong figure must not be able to debit
   * a seller without limit. Capped at the sale plus the fee.
   */
  it('never takes more than the sale and the fee when the dispute is for more than the sale', async () => {
    const s = await makeCourseSale('TRANSFERRED')
    await recordChargeback({ paymentIntentId: s.paymentIntentId, chargeId: null, amountCents: GROSS * 3, disputeId: dispute('p4') }, DISPUTED_AT)
    expect((await chargebackRows(dispute('p4')))[0].amountCents).toBe(-loss(GROSS))
  })
})

// ---------------------------------------------------------------------------
// The seller is told
// ---------------------------------------------------------------------------

describe('telling the seller', () => {
  it('notifies the debited seller once, not again on a replay, and never for a MyVow sale', async () => {
    const s = await makeCourseSale('TRANSFERRED')
    const input = { paymentIntentId: s.paymentIntentId, chargeId: null, amountCents: GROSS, disputeId: dispute('n1') }
    notify.mockClear()
    await recordChargeback(input, DISPUTED_AT)
    await recordChargeback(input, DISPUTED_AT)
    expect(notify).toHaveBeenCalledTimes(1)
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ userId: s.coachUserId, category: 'earnings', severity: 'ACTION' }))

    notify.mockClear()
    const mine = await paidShopOrder([{ productId: (await makeProduct()).id }])
    await recordChargeback({ paymentIntentId: mine.paymentIntentId, chargeId: null, amountCents: mine.totalCents, disputeId: dispute('n2') }, DISPUTED_AT)
    expect(notify).not.toHaveBeenCalled()
  })

  it('keeps the amount out of the log', async () => {
    const info = jest.spyOn(console, 'info').mockImplementation(() => {})
    try {
      const s = await makeCourseSale('TRANSFERRED')
      await recordChargeback({ paymentIntentId: s.paymentIntentId, chargeId: null, amountCents: GROSS, disputeId: dispute('n3') }, DISPUTED_AT)
      expect(info).toHaveBeenCalled()
      expect(JSON.stringify(info.mock.calls)).not.toMatch(/8000|10000|80\.00/)
    } finally {
      info.mockRestore()
    }
  })

  it('a failed notice never fails the debit', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    notify.mockRejectedValueOnce(new Error('mail down'))
    try {
      const s = await makeCourseSale('TRANSFERRED')
      const res = await recordChargeback({ paymentIntentId: s.paymentIntentId, chargeId: null, amountCents: GROSS, disputeId: dispute('n4') }, DISPUTED_AT)
      expect(res.matched).toBe('course')
      expect(await chargebackRows(dispute('n4'))).toHaveLength(1)
    } finally {
      warn.mockRestore()
    }
  })
})

// ---------------------------------------------------------------------------
// Round 2: a refund of a sale that was never released gives the debit back
// ---------------------------------------------------------------------------

describe('a refund after a chargeback on a sale that was not released', () => {
  it('returns the coach the share the chargeback took, since the sale will never credit it (course)', async () => {
    const s = await makeCourseSale('PAID')
    await recordChargeback({ paymentIntentId: s.paymentIntentId, chargeId: null, amountCents: GROSS, disputeId: dispute('o1') }, DISPUTED_AT)
    expect(await available(s.coachUserId)).toBe(-loss(GROSS))

    await sales.refundSale(adminActor as never, s.saleId, courseStripe(), AFTER)

    expect(await available(s.coachUserId)).toBe(0)
    const back = await prisma.shopSellerLedgerEntry.findMany({ where: { kind: 'CHARGEBACK_REVERSAL', sellerUserId: s.coachUserId } })
    expect(back).toHaveLength(1)
    expect(back[0]).toMatchObject({ amountCents: loss(GROSS), sourceRef: `chargeback-reversal:${dispute('o1')}`, availableAt: AFTER })
    // The dispute being won afterwards cannot return it a second time.
    expect((await reverseChargeback({ disputeId: dispute('o1') }, AFTER)).reversed).toBe(0)
    expect(await available(s.coachUserId)).toBe(0)
  })

  it('returns it for a coach product order too', async () => {
    const o = await paidProductOrder('PAID')
    const take = Math.floor((PRICE * (await activePlatformFeeBps(o.counselorId))) / 10_000)
    await recordChargeback({ paymentIntentId: o.paymentIntentId, chargeId: null, amountCents: PRICE, disputeId: dispute('o2') }, DISPUTED_AT)
    expect(await available(o.coachUserId)).toBe(-loss(PRICE))

    await orders.refundOrder(o.orderId, productStripe(), AFTER)

    expect(await available(o.coachUserId)).toBe(0)
    expect(await prisma.shopSellerLedgerEntry.count({ where: { kind: 'CHARGEBACK_REVERSAL', sellerUserId: o.coachUserId } })).toBe(1)
  })

  it('does not return anything when the sale had been released: the coach lost that money once', async () => {
    const s = await makeCourseSale('TRANSFERRED')
    await recordChargeback({ paymentIntentId: s.paymentIntentId, chargeId: null, amountCents: GROSS, disputeId: dispute('o3') }, DISPUTED_AT)
    await sales.refundSale(adminActor as never, s.saleId, courseStripe(), AFTER)
    expect(await prisma.shopSellerLedgerEntry.count({ where: { kind: 'CHARGEBACK_REVERSAL', sellerUserId: s.coachUserId } })).toBe(0)
    expect(await sumFor(s.coachUserId, ['EARNING_REVERSAL', 'CHARGEBACK'])).toBe(-loss(GROSS))
  })

  it('does nothing extra when an unreleased sale with no dispute is refunded', async () => {
    const s = await makeCourseSale('PAID')
    await sales.refundSale(adminActor as never, s.saleId, courseStripe(), AFTER)
    expect(await prisma.shopSellerLedgerEntry.count({ where: { sellerUserId: s.coachUserId } })).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// Round 2: what recordChargeback reports, so a missed event is visible
// ---------------------------------------------------------------------------

describe('what a delivery reports', () => {
  it('says how many debits it wrote: one the first time, none on a replay', async () => {
    const s = await makeCourseSale('TRANSFERRED')
    const input = { paymentIntentId: s.paymentIntentId, chargeId: null, amountCents: GROSS, disputeId: dispute('d1') }
    expect(await recordChargeback(input, DISPUTED_AT)).toEqual({ matched: 'course', debited: 1 })
    expect(await recordChargeback(input, DISPUTED_AT)).toEqual({ matched: 'course', debited: 0 })
  })

  it('writes none for a MyVow sale, an unknown payment, or an escrow', async () => {
    const mine = await paidShopOrder([{ productId: (await makeProduct()).id }])
    expect((await recordChargeback({ paymentIntentId: mine.paymentIntentId, chargeId: null, amountCents: mine.totalCents, disputeId: dispute('d2') }, DISPUTED_AT)).debited).toBe(0)
    expect((await recordChargeback({ paymentIntentId: `pi_unknown_${run}`, chargeId: null, amountCents: 100, disputeId: dispute('d3') }, DISPUTED_AT)).debited).toBe(0)
  })
})

describe('recordEscrowChargeback', () => {
  it('moves only a counseling escrow, and never debits a seller wallet', async () => {
    const s = await makeCourseSale('TRANSFERRED')
    // A course sale is not an escrow: nothing matches and nothing is debited.
    expect(await recordEscrowChargeback({ paymentIntentId: s.paymentIntentId, chargeId: null })).toEqual({ matched: null })
    expect(await prisma.shopSellerLedgerEntry.count({ where: { sellerUserId: s.coachUserId, kind: 'CHARGEBACK' } })).toBe(0)
  })
})

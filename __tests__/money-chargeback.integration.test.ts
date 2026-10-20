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
    expect(await available(seller)).toBe(-5000)
    const [entry] = await chargebackRows(dispute('a'))
    expect(entry).toMatchObject({ sellerUserId: seller, amountCents: -5000, sourceRef: `chargeback:${dispute('a')}`, availableAt: DISPUTED_AT })
  })

  it('makes a seller who still holds the money whole, not negative', async () => {
    const seller = await makeUser('COACH')
    const sale = await paidShopOrder([{ productId: (await makeProduct({ sellerUserId: seller })).id }])
    await recordChargeback({ paymentIntentId: sale.paymentIntentId, chargeId: null, amountCents: sale.totalCents, disputeId: dispute('b') }, DISPUTED_AT)
    expect(await available(seller)).toBe(0)
  })

  it('debits once when the dispute webhook is replayed', async () => {
    const seller = await makeUser('COACH')
    const sale = await paidShopOrder([{ productId: (await makeProduct({ sellerUserId: seller })).id }])
    const input = { paymentIntentId: sale.paymentIntentId, chargeId: null, amountCents: sale.totalCents, disputeId: dispute('c') }
    await recordChargeback(input, DISPUTED_AT)
    const again = await recordChargeback(input, DISPUTED_AT)
    expect(again.matched).toBe('shop')
    expect(await prisma.shopSellerLedgerEntry.count({ where: { sourceRef: `chargeback:${dispute('c')}` } })).toBe(1)
    expect(await available(seller)).toBe(0)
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
    expect(rows.map((r) => `${r.sellerUserId}:${r.amountCents}`).sort()).toEqual([`${sellerA}:-2000`, `${sellerB}:-6000`].sort())
    expect(await available(sellerA)).toBe(0)
    expect(await available(sellerB)).toBe(0)
  })

  /**
   * A partial dispute is split in proportion, like every other surface. The
   * seller bears their share of the disputed FRACTION, not the whole disputed
   * amount up to their credit: MyVow's fee, the shipping and the tax are not
   * the seller's money and must not come out of them. The denominator is what
   * the buyer paid -- the order's totalCents PLUS its taxCents, because
   * totalCents is pre-tax -- which is the figure Stripe disputes against. The
   * seller's lines never add up to the whole charge --
   * the admin fee and the processing fee are added on top of them (spec A1,
   * all fees come from the buyer) -- so every partial dispute has a
   * proportional answer that differs from the capped one.
   */
  it('takes a partial dispute from the seller in proportion to the charge, not in full', async () => {
    const seller = await makeUser('COACH')
    const sale = await paidShopOrder([
      { productId: (await makeProduct({ sellerUserId: seller, price: 20 })).id },
      { productId: (await makeProduct({ price: 80 })).id },
    ])
    // No tax on this one, so the charge is the pre-tax total; the case below
    // is the one that tells the two denominators apart.
    const charged = sale.chargedCents
    const disputed = Math.floor(charged / 2)

    await recordChargeback({ paymentIntentId: sale.paymentIntentId, chargeId: null, amountCents: disputed, disputeId: dispute('h') }, DISPUTED_AT)

    const [entry] = await chargebackRows(dispute('h'))
    expect(entry.amountCents).toBe(-Math.floor((2000 * disputed) / charged))
    // About half of the 2000 they were credited, and strictly less than the
    // whole of it -- which is what the old, total-only cap would have taken.
    expect(entry.amountCents).toBeGreaterThan(-2000)
    expect(entry.amountCents).toBeLessThan(-900)
  })

  /**
   * This case used to pin the opposite rule: a 1200 dispute on a single 5000
   * line took the whole 1200 from the seller. It does not, because the buyer
   * paid more than 5000 -- the admin and processing fees sit on top -- so part
   * of that 1200 is MyVow's fee coming back, and MyVow bears that part.
   */
  it('never takes more from the seller than their share of the dispute', async () => {
    const seller = await makeUser('COACH')
    const sale = await paidShopOrder([{ productId: (await makeProduct({ sellerUserId: seller })).id }])
    expect(sale.totalCents).toBeGreaterThan(5000) // the fees are on top of the line

    await recordChargeback({ paymentIntentId: sale.paymentIntentId, chargeId: null, amountCents: 1200, disputeId: dispute('h2') }, DISPUTED_AT)

    const [entry] = await chargebackRows(dispute('h2'))
    expect(entry.amountCents).toBe(-Math.floor((5000 * 1200) / sale.chargedCents))
    // Strictly less than the whole disputed amount: the difference is MyVow's.
    expect(entry.amountCents).toBeGreaterThan(-1200)
  })

  /**
   * The denominator includes the tax, because the buyer paid it.
   *
   * `Order.totalCents` is PRE-tax -- markShopOrderPaid asserts
   * `amount_subtotal === totalCents` and `amount_total === totalCents + taxCents`
   * against what Stripe actually charged -- so using totalCents alone makes the
   * fraction too large and the seller bears more than their share. That is the
   * same error, in the same direction, that proportioning was added to fix.
   *
   * Everything here is computed from the buyer's charge and the figures handed
   * to the fixture, never from the implementation's own denominator, so the
   * test cannot agree with a wrong one.
   */
  it('counts the tax the buyer paid in the charge the dispute is a fraction of', async () => {
    const seller = await makeUser('COACH')
    const TAX = 400
    const LINE = 5000
    const sale = await paidShopOrder([{ productId: (await makeProduct({ sellerUserId: seller, price: LINE / 100 })).id }], TAX)

    // The fixture charged Stripe the pre-tax total plus the tax, as a live
    // session does. Both denominators are therefore in play and differ by 400.
    expect(sale.chargedCents).toBe(sale.totalCents + TAX)

    const disputed = Math.floor(sale.chargedCents / 2)
    await recordChargeback({ paymentIntentId: sale.paymentIntentId, chargeId: null, amountCents: disputed, disputeId: dispute('h4') }, DISPUTED_AT)

    const [entry] = await chargebackRows(dispute('h4'))
    const owedOnTheRealCharge = Math.floor((LINE * disputed) / sale.chargedCents)
    const owedIfTaxWereIgnored = Math.floor((LINE * disputed) / sale.totalCents)
    // The two really do differ, so this case discriminates rather than merely
    // restating whichever formula the code happens to use.
    expect(owedIfTaxWereIgnored).toBeGreaterThan(owedOnTheRealCharge)
    expect(entry.amountCents).toBe(-owedOnTheRealCharge)
  })

  it('still takes the whole credited share when the dispute is for the whole charge', async () => {
    const seller = await makeUser('COACH')
    const sale = await paidShopOrder([{ productId: (await makeProduct({ sellerUserId: seller, price: 20 })).id }])
    await recordChargeback(
      { paymentIntentId: sale.paymentIntentId, chargeId: null, amountCents: sale.chargedCents, disputeId: dispute('h3') },
      DISPUTED_AT
    )
    expect((await chargebackRows(dispute('h3')))[0].amountCents).toBe(-2000)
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
  it('debits the coach the share the wallet credited, and matches by payment intent', async () => {
    const s = await makeCourseSale('TRANSFERRED')
    expect(await available(s.coachUserId)).toBe(8000)
    const res = await recordChargeback({ paymentIntentId: s.paymentIntentId, chargeId: null, amountCents: GROSS, disputeId: dispute('i') }, INSIDE_WINDOW)
    expect(res.matched).toBe('course')
    const [entry] = await chargebackRows(dispute('i'))
    expect(entry).toMatchObject({ sellerUserId: s.coachUserId, amountCents: -8000, sourceRef: `chargeback:${dispute('i')}` })
    // Still inside the clearing window, the debit matures with the credit it cancels.
    expect(entry.availableAt).toEqual(new Date(CREDITED.getTime() + 3 * DAY))
    expect(await available(s.coachUserId)).toBe(0)
  })

  it('goes negative when the coach has spent the money, and the next earning repays it', async () => {
    const s = await makeCourseSale('TRANSFERRED')
    expect(await payFromWallet(s.coachUserId, 8000, 'Spent', AFTER)).toBe(true)
    await recordChargeback({ paymentIntentId: s.paymentIntentId, chargeId: null, amountCents: GROSS, disputeId: dispute('j') }, AFTER)
    expect(await available(s.coachUserId)).toBe(-8000)

    // The next earning, once it clears, pays the debt before anything is withdrawable.
    await prisma.$transaction((tx) =>
      creditEarning(tx, { userId: s.coachUserId, kind: 'SESSION_EARNING', amountCents: 5000, sourceRef: `cb-next-${run}-j`, note: 'Next earning', now: AFTER })
    )
    expect(await available(s.coachUserId, LATER)).toBe(-3000)
  })

  it('debits the expected share of a sale not yet released, so its later credit nets out', async () => {
    const s = await makeCourseSale('PAID')
    const res = await recordChargeback({ paymentIntentId: s.paymentIntentId, chargeId: null, amountCents: GROSS, disputeId: dispute('k') }, DISPUTED_AT)
    expect(res.matched).toBe('course')
    const [entry] = await chargebackRows(dispute('k'))
    expect(entry.amountCents).toBe(-(GROSS - TAKE))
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
  it('debits the coach the share the wallet credited, and matches by payment intent', async () => {
    const o = await paidProductOrder('RELEASED')
    const row = await prisma.coachProductOrder.findUniqueOrThrow({ where: { id: o.orderId } })
    const payout = PRICE - Math.floor((PRICE * (await activePlatformFeeBps(o.counselorId))) / 10_000) - ORDER_FEE
    expect(row.coachPayoutCents).toBe(payout)
    expect(await available(o.coachUserId, LATER)).toBe(payout)

    const res = await recordChargeback({ paymentIntentId: o.paymentIntentId, chargeId: null, amountCents: PRICE, disputeId: dispute('n') }, LATER)
    expect(res.matched).toBe('coach-product')
    const [entry] = await chargebackRows(dispute('n'))
    expect(entry).toMatchObject({ sellerUserId: o.coachUserId, amountCents: -payout, sourceRef: `chargeback:${dispute('n')}` })
    expect(await available(o.coachUserId, LATER)).toBe(0)
  })

  it('debits the expected share of an order not yet released', async () => {
    const o = await paidProductOrder('PAID')
    const take = Math.floor((PRICE * (await activePlatformFeeBps(o.counselorId))) / 10_000)
    const res = await recordChargeback({ paymentIntentId: o.paymentIntentId, chargeId: null, amountCents: PRICE, disputeId: dispute('o') }, DISPUTED_AT)
    expect(res.matched).toBe('coach-product')
    const [entry] = await chargebackRows(dispute('o'))
    expect(entry.amountCents).toBe(-(PRICE - take))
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

  // This fixture records nothing as paid to the counselor -- no wallet credit
  // and no counselorTransferCents -- so there is genuinely nothing to take
  // back. The cases further down cover an escrow the counselor WAS paid for.
  it('still moves a released escrow to CHARGED_BACK, whether matched by payment intent or charge, and takes nothing from a counselor who was never paid', async () => {
    const byIntent = await releasedEscrow(`pi_esc_${run}`)
    const byCharge = await releasedEscrow(`ch_esc_${run}`)

    expect((await recordChargeback({ paymentIntentId: `pi_esc_${run}`, chargeId: null, amountCents: 10000, disputeId: dispute('r') }, DISPUTED_AT)).matched).toBe('escrow')
    expect((await recordChargeback({ paymentIntentId: null, chargeId: `ch_esc_${run}`, amountCents: 10000, disputeId: dispute('s') }, DISPUTED_AT)).matched).toBe('escrow')

    expect((await prisma.escrowTransaction.findUniqueOrThrow({ where: { id: byIntent.id } })).status).toBe('CHARGED_BACK')
    expect((await prisma.escrowTransaction.findUniqueOrThrow({ where: { id: byCharge.id } })).status).toBe('CHARGED_BACK')
    expect(await chargebackRows(dispute('r'))).toHaveLength(0)
  })

  /**
   * Spec A2: whoever the money came from bears the chargeback. A released
   * escrow credited the counselor SESSION_EARNING in this same ledger, so the
   * chargeback lands on their wallet exactly as a course or product sale's
   * does -- before this it returned debited 0 and MyVow absorbed the loss.
   */
  it('debits the counselor of a released escrow what their wallet was credited', async () => {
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
      amountCents: -8300,
      disputedSaleRef: `escrow:${e.id}`,
      availableAt: DISPUTED_AT,
    })
    expect(await available(e.coachUserId as string)).toBe(0)
  })

  it('debits a partial dispute on a released escrow in proportion to the charge', async () => {
    const e = await escrowIn(`pi_esc_part_${run}`, { status: 'RELEASED', credited: 8300 })
    // 5000 of a 10000 charge: half of the 8300 the counselor holds.
    await recordChargeback(
      { paymentIntentId: `pi_esc_part_${run}`, chargeId: null, amountCents: 5000, disputeId: dispute('esc2') },
      DISPUTED_AT
    )
    const [entry] = await chargebackRows(dispute('esc2'))
    expect(entry.amountCents).toBe(-4150)
  })

  it('debits a partially refunded escrow what it still holds, and records the chargeback', async () => {
    const e = await escrowIn(`pi_esc_pr_${run}`, { status: 'PARTIALLY_REFUNDED', credited: 4000 })
    const res = await recordChargeback(
      { paymentIntentId: `pi_esc_pr_${run}`, chargeId: null, amountCents: 10000, disputeId: dispute('esc3') },
      DISPUTED_AT
    )
    expect(res).toEqual({ matched: 'escrow', debited: 1 })
    expect((await escrowOf(e.id)).status).toBe('CHARGED_BACK')
    expect((await chargebackRows(dispute('esc3')))[0].amountCents).toBe(-4000)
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
    expect(await available(e.coachUserId as string)).toBe(0)
  })

  it('gives a won dispute on a released escrow its money back', async () => {
    const e = await escrowIn(`pi_esc_won_${run}`, { status: 'RELEASED', credited: 8300 })
    await recordChargeback(
      { paymentIntentId: `pi_esc_won_${run}`, chargeId: null, amountCents: 10000, disputeId: dispute('esc7') },
      DISPUTED_AT
    )
    expect(await available(e.coachUserId as string)).toBe(0)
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
    async function claimOn(escrowId: string, status: 'AWAITING_COUNSELOR' | 'AWAITING_REVIEW' | 'RESOLVED' | 'WITHDRAWN') {
      await prisma.disputeClaim.create({
        data: {
          escrowId,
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
      for (const status of ['AWAITING_COUNSELOR', 'AWAITING_REVIEW'] as const) {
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
    expect(await available(s.coachUserId)).toBe(0)

    await sales.refundSale(adminActor as never, s.saleId, courseStripe(), DISPUTED_AT)

    expect(await sumFor(s.coachUserId, ['EARNING_REVERSAL'])).toBe(0)
    expect(await available(s.coachUserId)).toBe(0)
  })

  it('a refund after the chargeback does not debit the coach a second time (coach product)', async () => {
    const o = await paidProductOrder('RELEASED')
    await recordChargeback({ paymentIntentId: o.paymentIntentId, chargeId: null, amountCents: PRICE, disputeId: dispute('r2') }, LATER)
    expect(await available(o.coachUserId, LATER)).toBe(0)

    await orders.refundOrder(o.orderId, productStripe(), LATER)

    expect(await sumFor(o.coachUserId, ['EARNING_REVERSAL'])).toBe(0)
    expect(await available(o.coachUserId, LATER)).toBe(0)
  })

  it('a refund after the chargeback does not debit the seller a second time (shop line)', async () => {
    const seller = await makeUser('COACH')
    const sale = await paidShopOrder([{ productId: (await makeProduct({ sellerUserId: seller })).id }])
    await recordChargeback({ paymentIntentId: sale.paymentIntentId, chargeId: null, amountCents: sale.totalCents, disputeId: dispute('r3') }, DISPUTED_AT)
    const item = await prisma.orderItem.findFirstOrThrow({ where: { orderId: sale.orderId } })

    await admin.refundLine(item.id, { createRefund: jest.fn(async () => ({ id: `re_${run}_${++n}` })) }, DISPUTED_AT)

    expect(await sumFor(seller, ['REFUND'])).toBe(0)
    expect(await available(seller)).toBe(0)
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
      // Whichever got there first, the coach lost the 8000 once, never 16000.
      expect(await sumFor(s.coachUserId, ['EARNING_REVERSAL', 'CHARGEBACK'])).toBe(-8000)
      expect(await available(s.coachUserId)).toBe(0)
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
    expect(await available(s.coachUserId)).toBe(0)

    const res = await reverseChargeback({ disputeId: dispute('w1') }, AFTER)
    await reverseChargeback({ disputeId: dispute('w1') }, AFTER)

    expect(res.reversed).toBe(1)
    const rows = await prisma.shopSellerLedgerEntry.findMany({ where: { kind: 'CHARGEBACK_REVERSAL', sourceRef: `chargeback-reversal:${dispute('w1')}` } })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ sellerUserId: s.coachUserId, amountCents: 8000, availableAt: AFTER })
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
    expect(await available(sellerA)).toBe(0)
    expect(await available(sellerB)).toBe(0)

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
    expect(await available(b.coachUserId)).toBe(0)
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
    expect(after).toMatchObject({ availableCents: 0, lifetimeSalesCents: 5000, refundedCents: 5000 })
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
    expect(b.availableCents).toBe(-8000)
    expect(identityHolds(b)).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// A dispute for less than the sale takes proportionally less
// ---------------------------------------------------------------------------

describe('a partial dispute', () => {
  it('takes the coach share in proportion on a course sale', async () => {
    const s = await makeCourseSale('TRANSFERRED')
    await recordChargeback({ paymentIntentId: s.paymentIntentId, chargeId: null, amountCents: 5000, disputeId: dispute('p1') }, DISPUTED_AT)
    const [entry] = await chargebackRows(dispute('p1'))
    // Half the 10000 sale is disputed: half of the 8000 share, not 5000.
    expect(entry.amountCents).toBe(-4000)
  })

  it('takes it in proportion on a sale not yet released', async () => {
    const s = await makeCourseSale('PAID')
    await recordChargeback({ paymentIntentId: s.paymentIntentId, chargeId: null, amountCents: 5000, disputeId: dispute('p2') }, DISPUTED_AT)
    const [entry] = await chargebackRows(dispute('p2'))
    expect(entry.amountCents).toBe(-Math.floor((GROSS - TAKE) / 2))
  })

  it('takes it in proportion on a coach product order', async () => {
    const o = await paidProductOrder('RELEASED')
    const row = await prisma.coachProductOrder.findUniqueOrThrow({ where: { id: o.orderId } })
    await recordChargeback({ paymentIntentId: o.paymentIntentId, chargeId: null, amountCents: PRICE / 2, disputeId: dispute('p3') }, LATER)
    const [entry] = await chargebackRows(dispute('p3'))
    expect(entry.amountCents).toBe(-Math.floor((row.coachPayoutCents as number) / 2))
  })

  it('never takes more than the share when the dispute is for more than the sale', async () => {
    const s = await makeCourseSale('TRANSFERRED')
    await recordChargeback({ paymentIntentId: s.paymentIntentId, chargeId: null, amountCents: GROSS * 3, disputeId: dispute('p4') }, DISPUTED_AT)
    expect((await chargebackRows(dispute('p4')))[0].amountCents).toBe(-8000)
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
    expect(await available(s.coachUserId)).toBe(-(GROSS - TAKE))

    await sales.refundSale(adminActor as never, s.saleId, courseStripe(), AFTER)

    expect(await available(s.coachUserId)).toBe(0)
    const back = await prisma.shopSellerLedgerEntry.findMany({ where: { kind: 'CHARGEBACK_REVERSAL', sellerUserId: s.coachUserId } })
    expect(back).toHaveLength(1)
    expect(back[0]).toMatchObject({ amountCents: GROSS - TAKE, sourceRef: `chargeback-reversal:${dispute('o1')}`, availableAt: AFTER })
    // The dispute being won afterwards cannot return it a second time.
    expect((await reverseChargeback({ disputeId: dispute('o1') }, AFTER)).reversed).toBe(0)
    expect(await available(s.coachUserId)).toBe(0)
  })

  it('returns it for a coach product order too', async () => {
    const o = await paidProductOrder('PAID')
    const take = Math.floor((PRICE * (await activePlatformFeeBps(o.counselorId))) / 10_000)
    await recordChargeback({ paymentIntentId: o.paymentIntentId, chargeId: null, amountCents: PRICE, disputeId: dispute('o2') }, DISPUTED_AT)
    expect(await available(o.coachUserId)).toBe(-(PRICE - take))

    await orders.refundOrder(o.orderId, productStripe(), AFTER)

    expect(await available(o.coachUserId)).toBe(0)
    expect(await prisma.shopSellerLedgerEntry.count({ where: { kind: 'CHARGEBACK_REVERSAL', sellerUserId: o.coachUserId } })).toBe(1)
  })

  it('does not return anything when the sale had been released: the coach lost that money once', async () => {
    const s = await makeCourseSale('TRANSFERRED')
    await recordChargeback({ paymentIntentId: s.paymentIntentId, chargeId: null, amountCents: GROSS, disputeId: dispute('o3') }, DISPUTED_AT)
    await sales.refundSale(adminActor as never, s.saleId, courseStripe(), AFTER)
    expect(await prisma.shopSellerLedgerEntry.count({ where: { kind: 'CHARGEBACK_REVERSAL', sellerUserId: s.coachUserId } })).toBe(0)
    expect(await sumFor(s.coachUserId, ['EARNING_REVERSAL', 'CHARGEBACK'])).toBe(-8000)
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

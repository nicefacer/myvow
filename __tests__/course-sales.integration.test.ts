/**
 * @jest-environment node
 */

/**
 * Course sales against a real database, Stripe faked: a sale is released into
 * the coach's wallet (never transferred), exactly once, clearing exactly once;
 * a sale paid out by transfer before the wallet existed still reverses by
 * transfer; a refund after release takes the earning back from the wallet.
 * Run `npm run test:db:reset` first.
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

jest.mock('@/lib/notifications/notify', () => ({ notify: jest.fn() }))

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const sales = require('@/lib/course-builder/sales') as typeof import('@/lib/course-builder/sales')
const { walletBalance } = require('@/lib/wallet/wallet') as typeof import('@/lib/wallet/wallet')
const { clearsAt } = require('@/lib/money/clearing') as typeof import('@/lib/money/clearing')
/* eslint-enable @typescript-eslint/no-require-imports */
const { settleCourseSale, settleDueCourseSales, refundSale } = sales
type FakeStripe = import('@/lib/course-builder/sales').CourseSalesStripe & {
  [K in keyof import('@/lib/course-builder/sales').CourseSalesStripe]: jest.Mock
}

const CREDITED = new Date('2026-01-01T00:00:00Z')
const AFTER_CLEARING = new Date('2026-02-01T00:00:00Z')
const DAY = 86_400_000
const GROSS = 10_000
const TAKE = 1_700
const FEE = 300 // 10000 - 1700 - 300 = 8000 to the coach

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0
const adminActor = { userId: 'admin-actor', role: 'ADMIN' as const }

function fakeStripe(over: Partial<Record<string, jest.Mock>> = {}): FakeStripe {
  return {
    createCheckoutSession: jest.fn(async () => ({ id: `cs_${run}_${++n}`, url: 'https://checkout.stripe.test/c' })),
    settledProcessorFee: jest.fn(async () => ({
      status: 'settled',
      feeCents: FEE,
      feeCurrency: 'usd',
      chargeAmountCents: GROSS,
      chargeCurrency: 'usd',
      feeRef: 'txn_1',
    })),
    createRefund: jest.fn(async () => ({ id: `re_${run}_${++n}` })),
    reverseTransfer: jest.fn(async () => ({ id: `trr_${run}_${++n}` })),
    ...over,
  } as unknown as FakeStripe
}

type Fixture = { coachUserId: string; counselorId: string; courseId: string }
let fixture: Fixture

async function makeUser(tag: string) {
  n += 1
  return prisma.user.create({
    data: { email: `cs-${tag}-${n}-${run}@example.test`, firstName: 'U', lastName: `N${n}`, role: 'MEMBER' },
    select: { id: true },
  })
}

async function makeFixture(): Promise<Fixture> {
  const coach = await makeUser('coach')
  n += 1
  const counselor = await prisma.counselor.create({
    data: {
      userId: coach.id,
      providerType: 'PASTORAL_COACH',
      firstName: 'C',
      lastName: `N${n}`,
      emailAddress: `cs-c-${n}-${run}@test.invalid`,
      hourlyRateCents: 10_000,
      isApproved: true,
      approvedAt: CREDITED,
      // No bank account: the wallet needs none to be credited.
      payoutsEnabled: false,
    },
    select: { id: true },
  })
  n += 1
  const course = await prisma.coachCourse.create({
    data: { ownerUserId: coach.id, slug: `cs-${n}-${run}`, title: 'A course', priceCents: GROSS, currency: 'USD' },
    select: { id: true },
  })
  return { coachUserId: coach.id, counselorId: counselor.id, courseId: course.id }
}

beforeAll(async () => {
  fixture = await makeFixture()
})

async function makeSale(over: Record<string, unknown> = {}, fx: Fixture = fixture) {
  const buyer = await makeUser('buyer')
  n += 1
  const enrollment = await prisma.coachCourseEnrollment.create({
    data: { courseId: fx.courseId, userId: buyer.id, status: 'ACTIVE', enrolledAt: CREDITED },
    select: { id: true },
  })
  return prisma.coachCourseSale.create({
    data: {
      courseId: fx.courseId,
      enrollmentId: enrollment.id,
      buyerUserId: buyer.id,
      counselorId: fx.counselorId,
      grossCents: GROSS,
      currency: 'USD',
      platformFeeBps: 1700,
      platformTakeCents: TAKE,
      status: 'PAID',
      paidAt: CREDITED,
      stripeCheckoutSessionId: `cs_sale_${n}_${run}`,
      stripePaymentIntentId: `pi_sale_${n}_${run}`,
      ...over,
    },
  })
}

const entriesFor = (saleId: string, kind = 'COURSE_EARNING') =>
  prisma.shopSellerLedgerEntry.findMany({ where: { sourceRef: `course-sale:${saleId}`, kind: kind as never } })

describe('a course sale is released into the wallet', () => {
  it('credits the coach wallet instead of transferring', async () => {
    const sale = await makeSale()
    const stripe = fakeStripe()
    await settleCourseSale(sale.id, CREDITED, stripe)
    const entry = await prisma.shopSellerLedgerEntry.findUnique({
      where: { sourceRef_kind: { sourceRef: `course-sale:${sale.id}`, kind: 'COURSE_EARNING' } },
    })
    expect(entry?.amountCents).toBe(8000)
    expect(entry?.sellerUserId).toBe(fixture.coachUserId)
    expect(await prisma.coachCourseSale.findUniqueOrThrow({ where: { id: sale.id } })).toMatchObject({
      status: 'TRANSFERRED',
      processorFeeCents: FEE,
      coachPayoutCents: 8000,
      stripeTransferId: null,
    })
  })

  it('clears once, 3 days after the credit, not twice', async () => {
    const sale = await makeSale()
    await settleCourseSale(sale.id, CREDITED, fakeStripe())
    const [entry] = await entriesFor(sale.id)
    expect(entry.availableAt).toEqual(clearsAt('SERVICE', CREDITED))
    expect(entry.availableAt).toEqual(new Date(CREDITED.getTime() + 3 * DAY))
  })

  it('credits once when settled twice', async () => {
    const sale = await makeSale()
    const stripe = fakeStripe()
    await settleCourseSale(sale.id, CREDITED, stripe)
    await settleCourseSale(sale.id, CREDITED, stripe)
    expect(await entriesFor(sale.id)).toHaveLength(1)
  })

  it('credits once when two settlements race', async () => {
    const sale = await makeSale()
    const stripe = fakeStripe()
    await Promise.all([settleCourseSale(sale.id, CREDITED, stripe), settleCourseSale(sale.id, CREDITED, stripe)])
    expect(await entriesFor(sale.id)).toHaveLength(1)
  })

  it('does not settle a sale that is not paid', async () => {
    const sale = await makeSale({ status: 'PENDING', paidAt: null })
    await settleCourseSale(sale.id, CREDITED, fakeStripe())
    expect(await entriesFor(sale.id)).toHaveLength(0)
    expect((await prisma.coachCourseSale.findUniqueOrThrow({ where: { id: sale.id } })).status).toBe('PENDING')
  })

  it('leaves the sale PAID, uncredited and explained while the processor fee is unknown', async () => {
    const sale = await makeSale()
    const stripe = fakeStripe({ settledProcessorFee: jest.fn(async () => ({ status: 'pending', reason: 'not yet' })) })
    await settleCourseSale(sale.id, CREDITED, stripe)
    expect(await entriesFor(sale.id)).toHaveLength(0)
    expect(await prisma.coachCourseSale.findUniqueOrThrow({ where: { id: sale.id } })).toMatchObject({
      status: 'PAID',
      lastTransferError: expect.stringMatching(/pending/),
    })
  })

  it('records a zero payout without a credit when fees exceed the coach share', async () => {
    const sale = await makeSale()
    const stripe = fakeStripe({
      settledProcessorFee: jest.fn(async () => ({ status: 'settled', feeCents: 9000, feeCurrency: 'usd', chargeAmountCents: GROSS, chargeCurrency: 'usd', feeRef: 't' })),
    })
    await settleCourseSale(sale.id, CREDITED, stripe)
    expect(await entriesFor(sale.id)).toHaveLength(0)
    expect(await prisma.coachCourseSale.findUniqueOrThrow({ where: { id: sale.id } })).toMatchObject({ status: 'TRANSFERRED', coachPayoutCents: 0 })
  })

  it('does not release a sale whose coach has no MyVow account to credit', async () => {
    // The sale must not be marked released with nothing in any wallet.
    const sale = await makeSale()
    const spy = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    const orphan = await prisma.counselor.create({
      data: {
        providerType: 'PASTORAL_COACH',
        firstName: 'O',
        lastName: 'Rphan',
        emailAddress: `cs-orphan-${++n}-${run}@test.invalid`,
        hourlyRateCents: 10_000,
      },
      select: { id: true },
    })
    await prisma.coachCourseSale.update({ where: { id: sale.id }, data: { counselorId: orphan.id } })
    await settleCourseSale(sale.id, CREDITED, fakeStripe())
    expect(spy).toHaveBeenCalled()
    spy.mockRestore()
    expect(await entriesFor(sale.id)).toHaveLength(0)
    expect(await prisma.coachCourseSale.findUniqueOrThrow({ where: { id: sale.id } })).toMatchObject({
      status: 'PAID',
      lastTransferError: expect.stringMatching(/no MyVow account/),
    })
    // Retire it so later sweeps (this suite's and others') do not keep warning about it.
    await prisma.coachCourseSale.update({ where: { id: sale.id }, data: { status: 'EXPIRED' } })
  })
})

describe('sales sold under the old refund hold are grandfathered', () => {
  it('waits out transferAfter, then settles', async () => {
    const sale = await makeSale({ transferAfter: new Date(CREDITED.getTime() + 7 * DAY) })
    const stripe = fakeStripe()
    await settleCourseSale(sale.id, new Date(CREDITED.getTime() + 6 * DAY), stripe)
    expect(await entriesFor(sale.id)).toHaveLength(0)
    expect(stripe.settledProcessorFee).not.toHaveBeenCalled()
    await settleCourseSale(sale.id, new Date(CREDITED.getTime() + 8 * DAY), stripe)
    expect(await entriesFor(sale.id)).toHaveLength(1)
  })

  it('the sweep settles due sales, with or without a hold, and leaves a held one', async () => {
    const noHold = await makeSale()
    const heldPast = await makeSale({ transferAfter: new Date(CREDITED.getTime() - DAY) })
    const heldFuture = await makeSale({ transferAfter: new Date(CREDITED.getTime() + 30 * DAY) })
    // The sweep is not scoped to this suite's sales, so the fee is final only
    // for these three; any other PAID sale in the shared database is deferred.
    const mine = new Set([noHold, heldPast, heldFuture].map((s) => s.stripeCheckoutSessionId))
    const stripe = fakeStripe({
      settledProcessorFee: jest.fn(async (sessionId: string) =>
        mine.has(sessionId)
          ? { status: 'settled', feeCents: FEE, feeCurrency: 'usd', chargeAmountCents: GROSS, chargeCurrency: 'usd', feeRef: 'txn_1' }
          : { status: 'pending', reason: 'not this suite' }
      ),
    })
    const result = await settleDueCourseSales(stripe, { now: CREDITED, limit: 1000 })
    expect(result.settled).toBeGreaterThanOrEqual(2)
    expect(await entriesFor(noHold.id)).toHaveLength(1)
    expect(await entriesFor(heldPast.id)).toHaveLength(1)
    expect(await entriesFor(heldFuture.id)).toHaveLength(0)
  })
})

describe('refunds', () => {
  it('reverses a wallet credit on refund, without touching Stripe transfers', async () => {
    // Its own coach, so the balance below is this sale's alone.
    const own = await makeFixture()
    const sale = await makeSale({}, own)
    const stripe = fakeStripe()
    await settleCourseSale(sale.id, CREDITED, stripe)
    await refundSale(adminActor, sale.id, stripe, CREDITED)
    expect(stripe.reverseTransfer).not.toHaveBeenCalled()
    expect(stripe.createRefund).toHaveBeenCalledTimes(1)
    expect((await entriesFor(sale.id, 'EARNING_REVERSAL')).map((e) => e.amountCents)).toEqual([-8000])
    // Credit and reversal net to zero for this sale at any instant after clearing.
    const credited = (await entriesFor(sale.id))[0]
    const reversal = (await entriesFor(sale.id, 'EARNING_REVERSAL'))[0]
    expect(credited.amountCents + reversal.amountCents).toBe(0)
    expect(reversal.availableAt).toEqual(credited.availableAt)
    // Net of the credit and its reversal the wallet holds nothing.
    expect((await walletBalance(own.coachUserId, AFTER_CLEARING)).availableCents).toBe(0)
  })

  it('reverses the earning when a settlement lands between the refund read and the refund write', async () => {
    const own = await makeFixture()
    const sale = await makeSale({}, own)
    const stripe = fakeStripe()
    // refundSale has read the sale as PAID; Stripe refunds the buyer, and the
    // settlement commits during that call. Without a conditional write the
    // sale would end REFUNDED with the coach keeping a credit nobody reverses.
    stripe.createRefund.mockImplementation(async () => {
      await settleCourseSale(sale.id, CREDITED, fakeStripe())
      return { id: `re_${run}_${++n}` }
    })
    await expect(refundSale(adminActor, sale.id, stripe, CREDITED)).resolves.toEqual({ status: 'REFUNDED' })
    expect(await prisma.coachCourseSale.findUniqueOrThrow({ where: { id: sale.id } })).toMatchObject({ status: 'REFUNDED', stripeRefundId: expect.any(String) })
    expect((await prisma.coachCourseEnrollment.findUniqueOrThrow({ where: { id: sale.enrollmentId } })).status).toBe('REFUNDED')
    expect((await entriesFor(sale.id)).map((e) => e.amountCents)).toEqual([8000])
    expect((await entriesFor(sale.id, 'EARNING_REVERSAL')).map((e) => e.amountCents)).toEqual([-8000])
    expect((await walletBalance(own.coachUserId, AFTER_CLEARING)).availableCents).toBe(0)
  })

  it('reverses once when refunded twice', async () => {
    const sale = await makeSale()
    const stripe = fakeStripe()
    await settleCourseSale(sale.id, CREDITED, stripe)
    await refundSale(adminActor, sale.id, stripe, CREDITED)
    await refundSale(adminActor, sale.id, stripe, CREDITED)
    expect(await entriesFor(sale.id, 'EARNING_REVERSAL')).toHaveLength(1)
  })

  it('still reverses the transfer for a sale paid out the old way', async () => {
    const transferId = `tr_old_${run}_${++n}`
    const sale = await makeSale({
      status: 'TRANSFERRED',
      processorFeeCents: FEE,
      coachPayoutCents: 8000,
      transferredAt: CREDITED,
      stripeTransferId: transferId,
    })
    const stripe = fakeStripe()
    await refundSale(adminActor, sale.id, stripe, CREDITED)
    expect(stripe.reverseTransfer).toHaveBeenCalledWith(transferId, { amount: 8000 }, expect.any(String))
    expect(await entriesFor(sale.id, 'EARNING_REVERSAL')).toHaveLength(0)
  })

  it('refunds a paid, unsettled sale without touching the coach', async () => {
    const sale = await makeSale()
    const stripe = fakeStripe()
    await refundSale(adminActor, sale.id, stripe, CREDITED)
    expect(stripe.reverseTransfer).not.toHaveBeenCalled()
    expect(await entriesFor(sale.id, 'EARNING_REVERSAL')).toHaveLength(0)
    expect((await prisma.coachCourseSale.findUniqueOrThrow({ where: { id: sale.id } })).status).toBe('REFUNDED')
  })
})

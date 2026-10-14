/**
 * @jest-environment node
 */
jest.mock('@/lib/prisma', () => {
  const m = () => ({ findUnique: jest.fn(), findFirst: jest.fn(), findMany: jest.fn(), create: jest.fn(), update: jest.fn(), updateMany: jest.fn() })
  const prisma: any = { counselor: m(), coachCourseSale: m(), coachCourseEnrollment: m(), coachCourse: m() }
  prisma.$transaction = jest.fn((arg: any) => (typeof arg === 'function' ? arg(prisma) : Promise.all(arg)))
  return { prisma }
})
jest.mock('@/lib/escrow/ledger', () => ({ activePlatformFeeBps: jest.fn(async () => 1700) }))
jest.mock('@/lib/wallet/wallet', () => ({ creditEarning: jest.fn(async () => 'entry-1'), reverseEarning: jest.fn(async () => undefined) }))

import { prisma } from '@/lib/prisma'
import { creditEarning, reverseEarning } from '@/lib/wallet/wallet'
import { startCheckout, markSalePaid, runCoursePayouts, refundSale, payoutHoldDays, type CourseSalesStripe } from '@/lib/course-builder/sales'

const p = prisma as any
const SALE = '11111111-1111-4111-8111-111111111111'
const course = { id: 'c1', slug: 'healing-after-an-affair-ab12', priceCents: 10_000, currency: 'USD', ownerUserId: 'coach' }

function fakeStripe(over: Partial<CourseSalesStripe> = {}): CourseSalesStripe & { [K in keyof CourseSalesStripe]: jest.Mock } {
  return {
    createCheckoutSession: jest.fn(async () => ({ id: 'cs_1', url: 'https://checkout.stripe.com/c/cs_1' })),
    settledProcessorFee: jest.fn(async () => ({ status: 'settled', feeCents: 320, feeCurrency: 'usd', chargeAmountCents: 10_000, chargeCurrency: 'usd', feeRef: 'txn_1' })),
    paymentIntentForSession: jest.fn(async () => ({ paymentIntentId: 'pi_1', chargeId: 'ch_1' })),
    createTransfer: jest.fn(async () => ({ id: 'tr_1' })),
    createRefund: jest.fn(async () => ({ id: 're_1' })),
    reverseTransfer: jest.fn(async () => ({ id: 'trr_1' })),
    ...over,
  } as never
}

beforeEach(() => {
  jest.clearAllMocks()
  process.env.NEXT_PUBLIC_APP_URL = 'https://myvow.test'
})

describe('startCheckout', () => {
  it('fixes the take at purchase and never sends the course title to Stripe', async () => {
    p.counselor.findFirst.mockResolvedValue({ id: 'counselor-1' })
    p.coachCourseSale.create.mockResolvedValue({ id: SALE })
    const stripe = fakeStripe()
    const res = await startCheckout({ course, enrollmentId: 'e1', buyerUserId: 'buyer', buyerEmail: 'b@example.com' }, stripe)
    expect(res).toEqual({ checkoutUrl: 'https://checkout.stripe.com/c/cs_1', saleId: SALE })
    expect(p.coachCourseSale.create.mock.calls[0][0].data).toMatchObject({ grossCents: 10_000, platformFeeBps: 1700, platformTakeCents: 1700, counselorId: 'counselor-1' })
    const params = stripe.createCheckoutSession.mock.calls[0][0]
    expect(JSON.stringify(params)).not.toMatch(/affair/i)
    expect(params.line_items[0].price_data.product_data.name).toBe('MyVow learning')
    expect(params.metadata).toEqual({ type: 'coach_course', saleId: SALE })
    expect(params.payment_intent_data.statement_descriptor_suffix).toBe('LEARNING')
    expect(p.coachCourseSale.update).toHaveBeenCalledWith({ where: { id: SALE }, data: { stripeCheckoutSessionId: 'cs_1' } })
  })

  it('refuses when the coach cannot be paid', async () => {
    p.counselor.findFirst.mockResolvedValue(null)
    await expect(startCheckout({ course, enrollmentId: 'e1', buyerUserId: 'b', buyerEmail: 'b@x' }, fakeStripe())).rejects.toMatchObject({ status: 409 })
    expect(p.coachCourseSale.create).not.toHaveBeenCalled()
  })

  it('refuses a free course', async () => {
    await expect(startCheckout({ course: { ...course, priceCents: 0 }, enrollmentId: 'e', buyerUserId: 'b', buyerEmail: 'b@x' }, fakeStripe())).rejects.toMatchObject({ status: 400 })
  })
})

describe('markSalePaid', () => {
  const sale = { id: SALE, status: 'PENDING', grossCents: 10_000, currency: 'USD', enrollmentId: 'e1', courseId: 'c1', stripeCheckoutSessionId: 'cs_1' }
  const session = { id: 'cs_1', metadata: { saleId: SALE }, amount_total: 10_000, currency: 'usd', payment_status: 'paid', payment_intent: 'pi_1' } as any

  it('activates the enrolment on the live release and starts the hold', async () => {
    p.coachCourseSale.findUnique.mockResolvedValue(sale)
    p.coachCourseSale.updateMany.mockResolvedValue({ count: 1 })
    p.coachCourse.findUnique.mockResolvedValue({ liveReleaseId: 'rel-2' })
    const before = Date.now()
    await expect(markSalePaid(session)).resolves.toEqual({ updated: true })
    const data = p.coachCourseSale.updateMany.mock.calls[0][0].data
    expect(data.status).toBe('PAID')
    expect(data.stripePaymentIntentId).toBe('pi_1')
    expect(data.transferAfter.getTime()).toBeGreaterThanOrEqual(before + payoutHoldDays() * 86_400_000)
    expect(p.coachCourseEnrollment.update).toHaveBeenCalledWith({ where: { id: 'e1' }, data: expect.objectContaining({ status: 'ACTIVE', releaseId: 'rel-2' }) })
  })

  it('is idempotent', async () => {
    p.coachCourseSale.findUnique.mockResolvedValue(sale)
    p.coachCourseSale.updateMany.mockResolvedValue({ count: 0 })
    await expect(markSalePaid(session)).resolves.toEqual({ updated: false })
    expect(p.coachCourseEnrollment.update).not.toHaveBeenCalled()
  })

  it('ignores a session that is unpaid, for another amount, or for another sale', async () => {
    p.coachCourseSale.findUnique.mockResolvedValue(sale)
    const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined)
    await expect(markSalePaid({ ...session, payment_status: 'unpaid' })).resolves.toEqual({ updated: false })
    await expect(markSalePaid({ ...session, amount_total: 1 })).resolves.toEqual({ updated: false })
    await expect(markSalePaid({ ...session, currency: 'eur' })).resolves.toEqual({ updated: false })
    await expect(markSalePaid({ ...session, id: 'cs_other' })).resolves.toEqual({ updated: false })
    spy.mockRestore()
    expect(p.coachCourseSale.updateMany).not.toHaveBeenCalled()
  })
})

describe('runCoursePayouts', () => {
  // Owner decision 2026-10-14: after the hold the sale is released into the
  // coach's wallet, never transferred straight to a bank.
  const due = { id: SALE, counselorId: 'k1', grossCents: 10_000, platformTakeCents: 1700, currency: 'USD', stripeCheckoutSessionId: 'cs_1' }
  const credit = creditEarning as jest.Mock
  beforeEach(() => {
    p.coachCourseSale.findMany.mockResolvedValue([due])
    p.counselor.findUnique.mockResolvedValue({ userId: 'coach-user' })
    p.coachCourseSale.updateMany.mockResolvedValue({ count: 1 })
  })

  it('credits gross - take - actual fee to the coach wallet, with the claim', async () => {
    const stripe = fakeStripe()
    await expect(runCoursePayouts(stripe)).resolves.toEqual({ examined: 1, transferred: 1, deferred: 0 })
    expect(p.coachCourseSale.updateMany.mock.calls[0][0]).toMatchObject({ where: { id: SALE, status: 'PAID' }, data: { status: 'TRANSFERRED', processorFeeCents: 320, coachPayoutCents: 7980 } })
    expect(credit).toHaveBeenCalledTimes(1)
    expect(credit.mock.calls[0][1]).toMatchObject({ userId: 'coach-user', kind: 'COURSE_EARNING', amountCents: 7980, sourceRef: `course-sale:${SALE}` })
    expect(stripe.createTransfer).not.toHaveBeenCalled()
    expect(p.$transaction).toHaveBeenCalled()
  })

  it('defers while the fee has not settled, and never estimates it', async () => {
    const stripe = fakeStripe({ settledProcessorFee: jest.fn(async () => ({ status: 'pending', reason: 'not yet' })) as never })
    await expect(runCoursePayouts(stripe)).resolves.toEqual({ examined: 1, transferred: 0, deferred: 1 })
    expect(credit).not.toHaveBeenCalled()
    expect(p.coachCourseSale.update.mock.calls[0][0].data.lastTransferError).toMatch(/pending/)
  })

  it('defers on a currency mismatch or a charge for another amount', async () => {
    let stripe = fakeStripe({ settledProcessorFee: jest.fn(async () => ({ status: 'settled', feeCents: 1, feeCurrency: 'gbp', chargeAmountCents: 10_000, chargeCurrency: 'usd', feeRef: 't' })) as never })
    await runCoursePayouts(stripe)
    stripe = fakeStripe({ settledProcessorFee: jest.fn(async () => ({ status: 'settled', feeCents: 1, feeCurrency: 'usd', chargeAmountCents: 9_999, chargeCurrency: 'usd', feeRef: 't' })) as never })
    await runCoursePayouts(stripe)
    expect(credit).not.toHaveBeenCalled()
  })

  it('defers when the coach has no MyVow account to credit', async () => {
    p.counselor.findUnique.mockResolvedValue({ userId: null })
    await expect(runCoursePayouts(fakeStripe())).resolves.toMatchObject({ transferred: 0, deferred: 1 })
    expect(credit).not.toHaveBeenCalled()
  })

  it('needs no bank account: a coach without payouts enabled is still credited', async () => {
    p.counselor.findUnique.mockResolvedValue({ userId: 'coach-user', stripeConnectAccountId: null, payoutsEnabled: false })
    await expect(runCoursePayouts(fakeStripe())).resolves.toMatchObject({ transferred: 1 })
    expect(credit).toHaveBeenCalledTimes(1)
  })

  it('does not credit twice when another run claimed the sale first', async () => {
    p.coachCourseSale.updateMany.mockResolvedValue({ count: 0 })
    await runCoursePayouts(fakeStripe())
    expect(credit).not.toHaveBeenCalled()
  })

  it('records a zero payout without a credit when fees exceed the coach share', async () => {
    const stripe = fakeStripe({ settledProcessorFee: jest.fn(async () => ({ status: 'settled', feeCents: 9000, feeCurrency: 'usd', chargeAmountCents: 10_000, chargeCurrency: 'usd', feeRef: 't' })) as never })
    await runCoursePayouts(stripe)
    expect(p.coachCourseSale.updateMany.mock.calls[0][0].data.coachPayoutCents).toBe(0)
    expect(credit).not.toHaveBeenCalled()
  })
})

describe('refundSale', () => {
  const admin = { userId: 'a', role: 'ADMIN' as const }

  it('is for administrators only', async () => {
    await expect(refundSale({ userId: 'c', role: 'COACH' }, SALE, fakeStripe())).rejects.toMatchObject({ status: 403 })
  })

  it('refunds before payout without touching the coach', async () => {
    p.coachCourseSale.findUnique.mockResolvedValue({ id: SALE, status: 'PAID', stripePaymentIntentId: 'pi_1', enrollmentId: 'e1' })
    const stripe = fakeStripe()
    await expect(refundSale(admin, SALE, stripe)).resolves.toEqual({ status: 'REFUNDED' })
    expect(stripe.reverseTransfer).not.toHaveBeenCalled()
    expect(stripe.createRefund).toHaveBeenCalledWith({ payment_intent: 'pi_1' }, `coach-course-refund-${SALE}`)
  })

  it('takes a released earning back from the wallet, before refunding', async () => {
    p.coachCourseSale.findUnique.mockResolvedValue({ id: SALE, status: 'TRANSFERRED', counselorId: 'k1', stripePaymentIntentId: 'pi_1', stripeTransferId: null, coachPayoutCents: 7980, enrollmentId: 'e1' })
    p.counselor.findUnique.mockResolvedValue({ userId: 'coach-user' })
    const stripe = fakeStripe()
    await refundSale(admin, SALE, stripe)
    expect(reverseEarning).toHaveBeenCalledWith(expect.objectContaining({ userId: 'coach-user', amountCents: 7980, sourceRef: `course-sale:${SALE}` }))
    expect(stripe.reverseTransfer).not.toHaveBeenCalled()
    expect((reverseEarning as jest.Mock).mock.invocationCallOrder[0]).toBeLessThan(stripe.createRefund.mock.invocationCallOrder[0])
  })

  it('reverses a pre-wallet bank transfer first', async () => {
    p.coachCourseSale.findUnique.mockResolvedValue({ id: SALE, status: 'TRANSFERRED', stripePaymentIntentId: 'pi_1', stripeTransferId: 'tr_1', coachPayoutCents: 7980, enrollmentId: 'e1' })
    const stripe = fakeStripe()
    await refundSale(admin, SALE, stripe)
    expect(stripe.reverseTransfer).toHaveBeenCalledWith('tr_1', { amount: 7980 }, `coach-course-reversal-${SALE}`)
    expect(stripe.reverseTransfer.mock.invocationCallOrder[0]).toBeLessThan(stripe.createRefund.mock.invocationCallOrder[0])
  })

  it('refuses an unpaid sale', async () => {
    p.coachCourseSale.findUnique.mockResolvedValue({ id: SALE, status: 'PENDING' })
    await expect(refundSale(admin, SALE, fakeStripe())).rejects.toMatchObject({ status: 409 })
  })
})

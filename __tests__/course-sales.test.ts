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

import { prisma } from '@/lib/prisma'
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
  const due = { id: SALE, counselorId: 'k1', grossCents: 10_000, platformTakeCents: 1700, currency: 'USD', stripeCheckoutSessionId: 'cs_1' }
  beforeEach(() => {
    p.coachCourseSale.findMany.mockResolvedValue([due])
    p.counselor.findUnique.mockResolvedValue({ stripeConnectAccountId: 'acct_1', payoutsEnabled: true })
    p.coachCourseSale.updateMany.mockResolvedValue({ count: 1 })
  })

  it('transfers gross - take - actual fee, idempotently', async () => {
    const stripe = fakeStripe()
    await expect(runCoursePayouts(stripe)).resolves.toEqual({ examined: 1, transferred: 1, deferred: 0 })
    expect(p.coachCourseSale.updateMany.mock.calls[0][0]).toMatchObject({ where: { id: SALE, status: 'PAID' }, data: { status: 'TRANSFERRED', processorFeeCents: 320, coachPayoutCents: 7980 } })
    const [params, key] = stripe.createTransfer.mock.calls[0]
    expect(params).toMatchObject({ amount: 7980, currency: 'usd', destination: 'acct_1', source_transaction: 'ch_1', transfer_group: SALE })
    expect(key).toBe(`coach-course-transfer-${SALE}`)
    expect(p.coachCourseSale.update).toHaveBeenCalledWith({ where: { id: SALE }, data: { stripeTransferId: 'tr_1' } })
  })

  it('defers while the fee has not settled, and never estimates it', async () => {
    const stripe = fakeStripe({ settledProcessorFee: jest.fn(async () => ({ status: 'pending', reason: 'not yet' })) as never })
    await expect(runCoursePayouts(stripe)).resolves.toEqual({ examined: 1, transferred: 0, deferred: 1 })
    expect(stripe.createTransfer).not.toHaveBeenCalled()
    expect(p.coachCourseSale.update.mock.calls[0][0].data.lastTransferError).toMatch(/pending/)
  })

  it('defers on a currency mismatch or a charge for another amount', async () => {
    let stripe = fakeStripe({ settledProcessorFee: jest.fn(async () => ({ status: 'settled', feeCents: 1, feeCurrency: 'gbp', chargeAmountCents: 10_000, chargeCurrency: 'usd', feeRef: 't' })) as never })
    await runCoursePayouts(stripe)
    expect(stripe.createTransfer).not.toHaveBeenCalled()
    stripe = fakeStripe({ settledProcessorFee: jest.fn(async () => ({ status: 'settled', feeCents: 1, feeCurrency: 'usd', chargeAmountCents: 9_999, chargeCurrency: 'usd', feeRef: 't' })) as never })
    await runCoursePayouts(stripe)
    expect(stripe.createTransfer).not.toHaveBeenCalled()
  })

  it('defers when the coach cannot be paid', async () => {
    p.counselor.findUnique.mockResolvedValue({ stripeConnectAccountId: 'acct_1', payoutsEnabled: false })
    const stripe = fakeStripe()
    await runCoursePayouts(stripe)
    expect(stripe.createTransfer).not.toHaveBeenCalled()
  })

  it('does not pay twice when another run claimed the sale first', async () => {
    p.coachCourseSale.updateMany.mockResolvedValue({ count: 0 })
    const stripe = fakeStripe()
    await runCoursePayouts(stripe)
    expect(stripe.createTransfer).not.toHaveBeenCalled()
  })

  it('puts the sale back if the transfer fails, to retry with the same key', async () => {
    const stripe = fakeStripe({ createTransfer: jest.fn(async () => { throw new Error('stripe down') }) as never })
    await expect(runCoursePayouts(stripe)).resolves.toMatchObject({ transferred: 0, deferred: 1 })
    expect(p.coachCourseSale.update).toHaveBeenCalledWith({ where: { id: SALE }, data: expect.objectContaining({ status: 'PAID', transferredAt: null }) })
  })

  it('records a zero payout without a transfer when fees exceed the coach share', async () => {
    const stripe = fakeStripe({ settledProcessorFee: jest.fn(async () => ({ status: 'settled', feeCents: 9000, feeCurrency: 'usd', chargeAmountCents: 10_000, chargeCurrency: 'usd', feeRef: 't' })) as never })
    await runCoursePayouts(stripe)
    expect(p.coachCourseSale.updateMany.mock.calls[0][0].data.coachPayoutCents).toBe(0)
    expect(stripe.createTransfer).not.toHaveBeenCalled()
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

  it('reverses the coach transfer first after payout', async () => {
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

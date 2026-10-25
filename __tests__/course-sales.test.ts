/**
 * @jest-environment node
 */
jest.mock('@/lib/prisma', () => {
  const m = () => ({ findUnique: jest.fn(), findFirst: jest.fn(), findMany: jest.fn(), create: jest.fn(), update: jest.fn(), updateMany: jest.fn() })
  const prisma: any = { counselor: m(), coachCourseSale: m(), coachCourseEnrollment: m(), coachCourse: m(), shopSellerLedgerEntry: m() }
  prisma.$transaction = jest.fn((arg: any) => (typeof arg === 'function' ? arg(prisma) : Promise.all(arg)))
  return { prisma }
})
jest.mock('@/lib/escrow/ledger', () => ({ activePlatformFeeBps: jest.fn(async () => 1700) }))
jest.mock('@/lib/wallet/wallet', () => ({ creditEarning: jest.fn(async () => 'entry-1'), reverseEarning: jest.fn(async () => undefined), returnChargebackOfUnreleasedSale: jest.fn(async () => 0) }))

import { prisma } from '@/lib/prisma'
import { creditEarning, reverseEarning } from '@/lib/wallet/wallet'
import { startCheckout, markSalePaid, settleCourseSale, settleDueCourseSales, refundSale, type CourseSalesStripe } from '@/lib/course-builder/sales'

const p = prisma as any
const SALE = '11111111-1111-4111-8111-111111111111'
const course = { id: 'c1', slug: 'healing-after-an-affair-ab12', priceCents: 10_000, currency: 'USD', ownerUserId: 'coach' }

function fakeStripe(over: Partial<CourseSalesStripe> = {}): CourseSalesStripe & { [K in keyof CourseSalesStripe]: jest.Mock } {
  return {
    createCheckoutSession: jest.fn(async () => ({ id: 'cs_1', url: 'https://checkout.stripe.com/c/cs_1' })),
    settledProcessorFee: jest.fn(async () => ({ status: 'settled', feeCents: 320, feeCurrency: 'usd', chargeAmountCents: 10_000, chargeCurrency: 'usd', feeRef: 'txn_1' })),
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

  it('activates the enrolment on the live release and records no hold on the sale', async () => {
    p.coachCourseSale.findUnique.mockResolvedValue(sale)
    p.coachCourseSale.updateMany.mockResolvedValue({ count: 1 })
    p.coachCourse.findUnique.mockResolvedValue({ liveReleaseId: 'rel-2' })
    await expect(markSalePaid(session)).resolves.toEqual({ updated: true })
    const data = p.coachCourseSale.updateMany.mock.calls[0][0].data
    expect(data.status).toBe('PAID')
    expect(data.stripePaymentIntentId).toBe('pi_1')
    // The clearing period lives on the wallet entry now, not on the sale.
    expect(data).not.toHaveProperty('transferAfter')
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

describe('settleCourseSale', () => {
  // Owner decision 2026-10-14: a sale is released into the coach's wallet,
  // never transferred straight to a bank. The credit dates its own clearing
  // (creditEarning), so nothing here computes an availability date.
  const NOW = new Date('2026-01-01T00:00:00Z')
  const DAY = 86_400_000
  const paid = { id: SALE, status: 'PAID', counselorId: 'k1', grossCents: 10_000, platformTakeCents: 1700, currency: 'USD', stripeCheckoutSessionId: 'cs_1', transferAfter: null }
  const credit = creditEarning as jest.Mock
  beforeEach(() => {
    p.coachCourseSale.findUnique.mockResolvedValue(paid)
    p.counselor.findUnique.mockResolvedValue({ userId: 'coach-user' })
    p.coachCourseSale.updateMany.mockResolvedValue({ count: 1 })
  })

  it('credits gross - take - actual fee to the coach wallet, in the claim transaction', async () => {
    const stripe = fakeStripe()
    await settleCourseSale(SALE, NOW, stripe)
    expect(p.coachCourseSale.updateMany.mock.calls[0][0]).toMatchObject({
      where: { id: SALE, status: 'PAID' },
      data: { status: 'TRANSFERRED', processorFeeCents: 320, coachPayoutCents: 7980, transferredAt: NOW },
    })
    expect(credit).toHaveBeenCalledTimes(1)
    expect(credit.mock.calls[0][1]).toMatchObject({ userId: 'coach-user', kind: 'COURSE_EARNING', amountCents: 7980, sourceRef: `course-sale:${SALE}`, now: NOW })
    // Clearing is applied once, by creditEarning: this call must not add a window.
    expect(credit.mock.calls[0][1]).not.toHaveProperty('availableAt')
    expect(p.$transaction).toHaveBeenCalledTimes(1)
  })

  it('defers while the fee has not settled, and never estimates it', async () => {
    const stripe = fakeStripe({ settledProcessorFee: jest.fn(async () => ({ status: 'pending', reason: 'not yet' })) as never })
    await settleCourseSale(SALE, NOW, stripe)
    expect(credit).not.toHaveBeenCalled()
    expect(p.coachCourseSale.updateMany).not.toHaveBeenCalled()
    expect(p.coachCourseSale.update.mock.calls[0][0].data.lastTransferError).toMatch(/pending/)
  })

  it('logs the cause and defers when the fee cannot be read', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined)
    const boom = new Error('stripe down')
    await settleCourseSale(SALE, NOW, fakeStripe({ settledProcessorFee: jest.fn(async () => { throw boom }) as never }))
    expect(spy).toHaveBeenCalledWith(expect.any(String), expect.anything(), boom)
    spy.mockRestore()
    expect(credit).not.toHaveBeenCalled()
    expect(p.coachCourseSale.update.mock.calls[0][0].data.lastTransferError).toMatch(/could not read/)
  })

  it('defers on a currency mismatch or a charge for another amount', async () => {
    await settleCourseSale(SALE, NOW, fakeStripe({ settledProcessorFee: jest.fn(async () => ({ status: 'settled', feeCents: 1, feeCurrency: 'gbp', chargeAmountCents: 10_000, chargeCurrency: 'usd', feeRef: 't' })) as never }))
    await settleCourseSale(SALE, NOW, fakeStripe({ settledProcessorFee: jest.fn(async () => ({ status: 'settled', feeCents: 1, feeCurrency: 'usd', chargeAmountCents: 9_999, chargeCurrency: 'usd', feeRef: 't' })) as never }))
    expect(credit).not.toHaveBeenCalled()
    expect(p.coachCourseSale.update).toHaveBeenCalledTimes(2)
  })

  it('defers when the coach has no MyVow account to credit', async () => {
    const spy = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    p.counselor.findUnique.mockResolvedValue({ userId: null })
    await settleCourseSale(SALE, NOW, fakeStripe())
    expect(spy).toHaveBeenCalled()
    spy.mockRestore()
    expect(credit).not.toHaveBeenCalled()
    expect(p.coachCourseSale.update.mock.calls[0][0].data.lastTransferError).toMatch(/no MyVow account/)
  })

  it('needs no bank account: a coach without payouts enabled is still credited', async () => {
    p.counselor.findUnique.mockResolvedValue({ userId: 'coach-user', stripeConnectAccountId: null, payoutsEnabled: false })
    await settleCourseSale(SALE, NOW, fakeStripe())
    expect(credit).toHaveBeenCalledTimes(1)
  })

  it('does not credit twice when another settlement claimed the sale first', async () => {
    p.coachCourseSale.updateMany.mockResolvedValue({ count: 0 })
    await settleCourseSale(SALE, NOW, fakeStripe())
    expect(credit).not.toHaveBeenCalled()
  })

  it('records a zero payout without a credit when fees exceed the coach share', async () => {
    const stripe = fakeStripe({ settledProcessorFee: jest.fn(async () => ({ status: 'settled', feeCents: 9000, feeCurrency: 'usd', chargeAmountCents: 10_000, chargeCurrency: 'usd', feeRef: 't' })) as never })
    await settleCourseSale(SALE, NOW, stripe)
    expect(p.coachCourseSale.updateMany.mock.calls[0][0].data.coachPayoutCents).toBe(0)
    expect(credit).not.toHaveBeenCalled()
  })

  it('leaves a sale that is not PAID alone', async () => {
    for (const status of ['PENDING', 'TRANSFERRED', 'REFUNDED', 'EXPIRED']) {
      p.coachCourseSale.findUnique.mockResolvedValue({ ...paid, status })
      await settleCourseSale(SALE, NOW, fakeStripe())
    }
    p.coachCourseSale.findUnique.mockResolvedValue(null)
    await settleCourseSale(SALE, NOW, fakeStripe())
    expect(p.coachCourseSale.updateMany).not.toHaveBeenCalled()
    expect(credit).not.toHaveBeenCalled()
  })

  it('keeps honouring the hold a sale was sold under, then settles it', async () => {
    p.coachCourseSale.findUnique.mockResolvedValue({ ...paid, transferAfter: new Date(NOW.getTime() + 7 * DAY) })
    const stripe = fakeStripe()
    await settleCourseSale(SALE, new Date(NOW.getTime() + 6 * DAY), stripe)
    expect(stripe.settledProcessorFee).not.toHaveBeenCalled()
    expect(credit).not.toHaveBeenCalled()
    await settleCourseSale(SALE, new Date(NOW.getTime() + 7 * DAY), stripe)
    expect(credit).toHaveBeenCalledTimes(1)
  })
})

describe('settleDueCourseSales', () => {
  const NOW = new Date('2026-01-01T00:00:00Z')
  const paid = { id: SALE, status: 'PAID', counselorId: 'k1', grossCents: 10_000, platformTakeCents: 1700, currency: 'USD', stripeCheckoutSessionId: 'cs_1', transferAfter: null }
  beforeEach(() => {
    p.coachCourseSale.findMany.mockResolvedValue([{ id: SALE }])
    p.coachCourseSale.findUnique.mockResolvedValue(paid)
    p.counselor.findUnique.mockResolvedValue({ userId: 'coach-user' })
    p.coachCourseSale.updateMany.mockResolvedValue({ count: 1 })
  })

  it('selects PAID sales with no hold or a hold that has passed, and never a disputed one', async () => {
    await expect(settleDueCourseSales(fakeStripe(), { now: NOW })).resolves.toEqual({ examined: 1, settled: 1, deferred: 0, failed: 0 })
    // `disputedAt: null` is the freeze a claim applies (plan task B4): a sale
    // under dispute is not credited to the coach while it is being settled,
    // because a credit that clears is a credit they can withdraw.
    expect(p.coachCourseSale.findMany.mock.calls[0][0].where).toEqual({
      status: 'PAID',
      disputedAt: null,
      OR: [{ transferAfter: null }, { transferAfter: { lte: NOW } }],
    })
  })

  it('counts a deferred sale and does not stop at it', async () => {
    p.coachCourseSale.findMany.mockResolvedValue([{ id: SALE }, { id: SALE }])
    const stripe = fakeStripe({ settledProcessorFee: jest.fn(async () => ({ status: 'pending', reason: 'not yet' })) as never })
    await expect(settleDueCourseSales(stripe, { now: NOW })).resolves.toEqual({ examined: 2, settled: 0, deferred: 2, failed: 0 })
  })

  it('logs the cause of a failed sale, counts it, and carries on', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined)
    const boom = new Error('database went away')
    p.counselor.findUnique.mockRejectedValueOnce(boom)
    p.coachCourseSale.findMany.mockResolvedValue([{ id: SALE }, { id: SALE }])
    await expect(settleDueCourseSales(fakeStripe(), { now: NOW })).resolves.toEqual({ examined: 2, settled: 1, deferred: 0, failed: 1 })
    expect(spy).toHaveBeenCalledWith(expect.any(String), { saleId: SALE }, boom)
    spy.mockRestore()
  })
})

describe('refundSale', () => {
  const admin = { userId: 'a', role: 'ADMIN' as const }
  beforeEach(() => {
    // The refund is recorded with a conditional claim on the status it read.
    p.coachCourseSale.updateMany.mockResolvedValue({ count: 1 })
  })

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
    p.shopSellerLedgerEntry.findUnique.mockResolvedValue({ sellerUserId: 'coach-user', amountCents: 7980 })
    const stripe = fakeStripe()
    const at = new Date('2026-01-01T00:00:00Z')
    await refundSale(admin, SALE, stripe, at)
    expect(p.shopSellerLedgerEntry.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { sourceRef_kind: { sourceRef: `course-sale:${SALE}`, kind: 'COURSE_EARNING' } } }))
    expect(reverseEarning).toHaveBeenCalledWith(expect.objectContaining({ userId: 'coach-user', amountCents: 7980, sourceRef: `course-sale:${SALE}`, now: at }))
    expect(stripe.reverseTransfer).not.toHaveBeenCalled()
    expect((reverseEarning as jest.Mock).mock.invocationCallOrder[0]).toBeLessThan(stripe.createRefund.mock.invocationCallOrder[0])
  })

  it('refuses to guess when a released sale has neither a transfer nor a wallet credit', async () => {
    p.coachCourseSale.findUnique.mockResolvedValue({ id: SALE, status: 'TRANSFERRED', counselorId: 'k1', stripePaymentIntentId: 'pi_1', stripeTransferId: null, coachPayoutCents: 7980, enrollmentId: 'e1' })
    p.shopSellerLedgerEntry.findUnique.mockResolvedValue(null)
    const stripe = fakeStripe()
    await expect(refundSale(admin, SALE, stripe)).rejects.toMatchObject({ status: 409 })
    expect(stripe.createRefund).not.toHaveBeenCalled()
    expect(reverseEarning).not.toHaveBeenCalled()
  })

  it('reverses a pre-wallet bank transfer first', async () => {
    p.coachCourseSale.findUnique.mockResolvedValue({ id: SALE, status: 'TRANSFERRED', stripePaymentIntentId: 'pi_1', stripeTransferId: 'tr_1', coachPayoutCents: 7980, enrollmentId: 'e1' })
    const stripe = fakeStripe()
    await refundSale(admin, SALE, stripe)
    expect(stripe.reverseTransfer).toHaveBeenCalledWith('tr_1', { amount: 7980 }, `coach-course-reversal-${SALE}`)
    expect(stripe.reverseTransfer.mock.invocationCallOrder[0]).toBeLessThan(stripe.createRefund.mock.invocationCallOrder[0])
  })

  describe('when the sale moves between the read and the refund write', () => {
    const paid = { id: SALE, status: 'PAID', counselorId: 'k1', stripePaymentIntentId: 'pi_1', stripeTransferId: null, coachPayoutCents: null, enrollmentId: 'e1' }
    const settled = { ...paid, status: 'TRANSFERRED', coachPayoutCents: 7980 }
    const at = new Date('2026-01-01T00:00:00Z')

    it('records the refund with a claim keyed on the status it read', async () => {
      p.coachCourseSale.findUnique.mockResolvedValue(paid)
      await refundSale(admin, SALE, fakeStripe(), at)
      expect(p.coachCourseSale.updateMany).toHaveBeenCalledWith({
        where: { id: SALE, status: 'PAID' },
        data: { status: 'REFUNDED', refundedAt: at, stripeRefundId: 're_1' },
      })
    })

    it('takes the earning back and still records the refund when it was settled in between', async () => {
      p.coachCourseSale.findUnique.mockResolvedValueOnce(paid).mockResolvedValueOnce(settled)
      p.coachCourseSale.updateMany.mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 1 })
      p.shopSellerLedgerEntry.findUnique.mockResolvedValue({ sellerUserId: 'coach-user', amountCents: 7980 })
      const stripe = fakeStripe()
      await expect(refundSale(admin, SALE, stripe, at)).resolves.toEqual({ status: 'REFUNDED' })
      expect(reverseEarning).toHaveBeenCalledWith(expect.objectContaining({ userId: 'coach-user', amountCents: 7980, sourceRef: `course-sale:${SALE}`, now: at }))
      expect(p.coachCourseSale.updateMany.mock.calls[1][0].where).toEqual({ id: SALE, status: 'TRANSFERRED' })
      expect(stripe.createRefund).toHaveBeenCalledTimes(1)
    })

    it('accepts a concurrent refund that finished first', async () => {
      p.coachCourseSale.findUnique.mockResolvedValueOnce(paid).mockResolvedValueOnce({ ...paid, status: 'REFUNDED' })
      p.coachCourseSale.updateMany.mockResolvedValue({ count: 0 })
      await expect(refundSale(admin, SALE, fakeStripe(), at)).resolves.toEqual({ status: 'REFUNDED' })
      expect(reverseEarning).not.toHaveBeenCalled()
    })

    it('fails loudly, never silent, when the sale is somewhere it cannot reconcile', async () => {
      const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined)
      p.coachCourseSale.findUnique.mockResolvedValueOnce(paid).mockResolvedValueOnce({ ...paid, status: 'EXPIRED' })
      p.coachCourseSale.updateMany.mockResolvedValue({ count: 0 })
      await expect(refundSale(admin, SALE, fakeStripe(), at)).rejects.toMatchObject({ status: 409 })
      expect(spy).toHaveBeenCalledWith(expect.stringContaining('changed underneath a refund'), expect.objectContaining({ saleId: SALE, nowStatus: 'EXPIRED' }))
      spy.mockRestore()
    })
  })

  it('refuses an unpaid sale', async () => {
    p.coachCourseSale.findUnique.mockResolvedValue({ id: SALE, status: 'PENDING' })
    await expect(refundSale(admin, SALE, fakeStripe())).rejects.toMatchObject({ status: 409 })
  })
})

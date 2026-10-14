/**
 * @jest-environment node
 */
jest.mock('@/lib/prisma', () => ({
  prisma: {
    order: { findMany: jest.fn() },
    covenantPayment: { findMany: jest.fn() },
    escrowTransaction: { findMany: jest.fn() },
    packagePurchase: { findMany: jest.fn() },
    coachCourseSale: { findMany: jest.fn() },
    coachProductOrder: { findMany: jest.fn() },
    eventRegistration: { findMany: jest.fn() },
  },
}))
const ledgerFindMany = jest.fn()
jest.mock('@/lib/rls', () => ({
  withRls: jest.fn((_u: string, _r: string, fn: (tx: unknown) => unknown) =>
    fn({ ledgerTransaction: { findMany: ledgerFindMany } })
  ),
}))

import { prisma } from '@/lib/prisma'
import { withRls } from '@/lib/rls'
import {
  listMemberTransactions,
  mapPaymentStatus,
  netSpendByCurrency,
  type MemberTransaction,
} from '@/lib/member-transactions'

const owner = { userId: 'u1', role: 'MEMBER', subjectId: 's1', email: 'me@test.invalid' }
const d = (iso: string) => new Date(iso)
const p = prisma as unknown as Record<string, { findMany: jest.Mock }>

beforeEach(() => {
  jest.clearAllMocks()
  for (const m of Object.values(p)) m.findMany.mockResolvedValue([])
  ledgerFindMany.mockResolvedValue([])
})

it('merges every source into one list, newest first, in minor units', async () => {
  p.order.findMany.mockResolvedValue([
    { id: 'o1', orderNumber: 'MV-1', total: '49.99', paymentStatus: 'PAID', createdAt: d('2026-09-01') },
  ])
  p.covenantPayment.findMany.mockResolvedValue([
    { id: 'c1', amount: '19.00', currency: 'usd', status: 'COMPLETED', description: null, transactionId: 't', createdAt: d('2026-09-05') },
  ])
  p.escrowTransaction.findMany.mockResolvedValue([
    { id: 'e1', grossAmountSourceCents: 12000, discountCents: 2000, sourceCurrency: 'usd', status: 'HELD', retainerSubscriptionId: null, createdAt: d('2026-09-10') },
  ])
  p.packagePurchase.findMany.mockResolvedValue([
    { id: 'p1', sessionCount: 6, totalCents: 54000, currency: 'USD', status: 'ACTIVE', createdAt: d('2026-08-01') },
  ])
  p.coachCourseSale.findMany.mockResolvedValue([
    { id: 's1', grossCents: 2500, currency: 'USD', status: 'REFUNDED', paidAt: d('2026-09-12'), refundedAt: d('2026-09-13'), createdAt: d('2026-09-11'), course: { title: 'Rebuilding Trust' } },
  ])
  p.eventRegistration.findMany.mockResolvedValue([
    { id: 'r1', amountPaid: '30', status: 'pending_payment', createdAt: d('2026-09-15'), event: { title: 'Marriage Retreat' } },
  ])
  p.coachProductOrder.findMany.mockResolvedValue([
    { id: 'g1', titleSnapshot: 'Couples intensive', grossCents: 30000, taxCents: 2400, currency: 'usd', status: 'DELIVERED', paidAt: d('2026-09-14'), createdAt: d('2026-09-14') },
  ])
  ledgerFindMany.mockResolvedValue([
    { id: 'l1', senderId: null, amount: '5.00', type: 'REFUND', status: 'COMPLETED', description: null, createdAt: d('2026-09-20') },
    { id: 'l0', senderId: 'u1', amount: '0', type: 'BOOST_FEE', status: 'COMPLETED', description: null, createdAt: d('2026-09-21') },
  ])

  const rows = await listMemberTransactions(owner)

  expect(rows.map((r) => r.id)).toEqual([
    'wallet:l1', 'event:r1', 'service:g1', 'course:s1', 'coaching:e1', 'chatrestore:c1', 'shop:o1', 'package:p1',
  ])
  const byId = Object.fromEntries(rows.map((r) => [r.id, r]))
  expect(byId['shop:o1']).toMatchObject({ amountCents: 4999, status: 'completed', description: 'Shop order #MV-1' })
  expect(byId['chatrestore:c1']).toMatchObject({ amountCents: 1900, currency: 'USD', description: 'ChatRestore plan' })
  expect(byId['coaching:e1']).toMatchObject({ amountCents: 10000, description: 'Coaching session' })
  expect(byId['package:p1'].description).toBe('Coaching package (6 sessions)')
  expect(byId['course:s1']).toMatchObject({ status: 'refunded', description: 'Course: Rebuilding Trust' })
  // What she paid, tax included; a paid order is complete money-wise.
  expect(byId['service:g1']).toMatchObject({ amountCents: 32400, currency: 'USD', status: 'completed', description: 'Service: Couples intensive' })
  expect(byId['event:r1']).toMatchObject({ status: 'pending', amountCents: 3000 })
  expect(byId['wallet:l1']).toMatchObject({ direction: 'in', description: 'Refund' })
  // Zero-value rows are dropped.
  expect(byId['wallet:l0']).toBeUndefined()
})

it('scopes every query to the viewer and never counts package-drawn sessions twice', async () => {
  await listMemberTransactions(owner, 5)
  expect(p.order.findMany.mock.calls[0][0].where).toEqual({ OR: [{ userId: 'u1' }, { paidByUserId: 'u1' }] })
  expect(p.covenantPayment.findMany.mock.calls[0][0].where).toEqual({ userId: 'u1' })
  expect(p.escrowTransaction.findMany.mock.calls[0][0].where).toEqual({ subjectId: 's1', packagePurchaseId: null })
  expect(p.packagePurchase.findMany.mock.calls[0][0].where).toEqual({ subjectId: 's1' })
  expect(p.coachCourseSale.findMany.mock.calls[0][0].where).toEqual({ buyerUserId: 'u1' })
  // An abandoned checkout never took money, so it is not a transaction.
  expect(p.coachProductOrder.findMany.mock.calls[0][0].where).toEqual({ buyerUserId: 'u1', status: { notIn: ['PENDING', 'CANCELLED'] } })
  expect(p.eventRegistration.findMany.mock.calls[0][0].where).toEqual({ email: 'me@test.invalid', amountPaid: { gt: 0 } })
  expect(withRls).toHaveBeenCalledWith('u1', 'MEMBER', expect.any(Function))
  expect(ledgerFindMany.mock.calls[0][0].where).toEqual({ OR: [{ senderId: 'u1' }, { receiverId: 'u1' }] })
  expect(p.order.findMany.mock.calls[0][0].take).toBe(5)
})

it('skips subject- and email-keyed sources when those are unknown', async () => {
  await listMemberTransactions({ ...owner, subjectId: null, email: null })
  expect(p.escrowTransaction.findMany).not.toHaveBeenCalled()
  expect(p.packagePurchase.findMany).not.toHaveBeenCalled()
  expect(p.eventRegistration.findMany).not.toHaveBeenCalled()
})

it('maps provider statuses onto a small vocabulary', () => {
  expect(mapPaymentStatus('PAID')).toBe('completed')
  expect(mapPaymentStatus('PARTIALLY_REFUNDED')).toBe('refunded')
  expect(mapPaymentStatus('CHARGED_BACK')).toBe('disputed')
  expect(mapPaymentStatus('EXPIRED')).toBe('cancelled')
  expect(mapPaymentStatus('PENDING_PAYMENT')).toBe('pending')
  expect(mapPaymentStatus('something-new')).toBe('pending')
})

it('nets completed spend per currency', () => {
  const t = (over: Partial<MemberTransaction>): MemberTransaction => ({
    id: 'x', source: 'shop', description: '', amountCents: 100, currency: 'USD', direction: 'out',
    status: 'completed', occurredAt: new Date(), reference: null, ...over,
  })
  expect(
    netSpendByCurrency([
      t({ amountCents: 1000 }),
      t({ amountCents: 300, direction: 'in' }),
      t({ amountCents: 999, status: 'pending' }),
      t({ amountCents: 500, currency: 'GBP' }),
    ])
  ).toEqual({ USD: 700, GBP: 500 })
})

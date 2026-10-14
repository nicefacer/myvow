/**
 * A member's transaction log: every payment she made (or received) on the
 * platform, from each table that records one, normalised into one list,
 * newest first. Read-only; the viewer's own records only.
 *
 * Sources and why each is filtered the way it is:
 *  - orders            shop orders she placed or paid for
 *  - covenant_payments ChatRestore plan payments
 *  - escrow_transactions  pay-per-session coaching; rows drawn from a package
 *                      are excluded because the package purchase itself is
 *                      the charge (counting both would double the money)
 *  - package_purchases coaching packages
 *  - coach_course_sales courses bought from coaches
 *  - coach_product_orders services bought from coaches (Slice 22c); abandoned
 *                      checkouts are excluded -- they never took money
 *  - event_registrations  paid tickets only, matched on her sealed email
 *  - ledger_transactions wallet movements (Phase-1 RLS table: read via withRls)
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import { withRls } from '@/lib/rls'

export type TransactionStatus = 'pending' | 'completed' | 'refunded' | 'failed' | 'disputed' | 'cancelled'

export type MemberTransaction = {
  /** Unique across sources: `<source>:<id>`. */
  id: string
  source: 'shop' | 'chatrestore' | 'coaching' | 'package' | 'course' | 'event' | 'wallet'
  description: string
  /** Minor units (cents). Always positive; see `direction`. */
  amountCents: number
  currency: string
  /** 'out' = money she paid; 'in' = money she received (refund, payout). */
  direction: 'out' | 'in'
  status: TransactionStatus
  occurredAt: Date
  reference: string | null
}

export type TransactionOwner = {
  userId: string
  role: string
  /** Pseudonymous subject id, which clinical/counselling payments key off. */
  subjectId: string | null
  /** Sealed identity email, for event registrations (keyed by email). */
  email: string | null
}

export const TRANSACTION_LOG_MAX = 200

function decimalToCents(value: unknown): number {
  // Prisma Decimal, number or numeric string; round half away from zero.
  const n = Number(typeof value === 'object' && value !== null ? String(value) : value)
  if (!Number.isFinite(n)) return 0
  return Math.round(Math.abs(n) * 100)
}

export function mapPaymentStatus(status: string): TransactionStatus {
  switch (status.toUpperCase()) {
    case 'PAID':
    case 'COMPLETED':
    case 'SUCCEEDED':
    case 'AUTHORIZED':
    case 'HELD':
    case 'RELEASED':
    case 'ACTIVE':
    case 'FULLY_DRAWN':
    case 'TRANSFERRED':
    case 'CONFIRMED':
    case 'REGISTERED':
    case 'ATTENDED':
      return 'completed'
    case 'REFUNDED':
    case 'PARTIALLY_REFUNDED':
      return 'refunded'
    case 'FAILED':
      return 'failed'
    case 'DISPUTED':
    case 'CHARGED_BACK':
      return 'disputed'
    case 'EXPIRED':
    case 'CANCELLED':
    case 'CANCELED':
      return 'cancelled'
    default:
      return 'pending'
  }
}

/** Human label for a ledger movement type, never echoing raw internals. */
export function ledgerLabel(type: string): string {
  switch (type.toUpperCase()) {
    case 'BOOST_FEE':
      return 'Boost fee'
    case 'TOP_UP':
      return 'Wallet top-up'
    case 'PAYOUT':
      return 'Payout'
    case 'REFUND':
      return 'Refund'
    default:
      return 'Wallet transaction'
  }
}

export async function listMemberTransactions(
  owner: TransactionOwner,
  limit: number = TRANSACTION_LOG_MAX
): Promise<MemberTransaction[]> {
  const take = Math.max(1, Math.min(limit, TRANSACTION_LOG_MAX))
  const { userId, subjectId, email } = owner

  const [orders, covenant, escrow, packages, courseSales, events, ledger, productOrders] = await Promise.all([
    prisma.order.findMany({
      where: { OR: [{ userId }, { paidByUserId: userId }] },
      orderBy: { createdAt: 'desc' },
      take,
      select: { id: true, orderNumber: true, total: true, paymentStatus: true, createdAt: true },
    }),
    prisma.covenantPayment.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take,
      select: { id: true, amount: true, currency: true, status: true, description: true, transactionId: true, createdAt: true },
    }),
    subjectId
      ? prisma.escrowTransaction.findMany({
          where: { subjectId, packagePurchaseId: null },
          orderBy: { createdAt: 'desc' },
          take,
          select: {
            id: true,
            grossAmountSourceCents: true,
            discountCents: true,
            sourceCurrency: true,
            status: true,
            retainerSubscriptionId: true,
            createdAt: true,
          },
        })
      : Promise.resolve([]),
    subjectId
      ? prisma.packagePurchase.findMany({
          where: { subjectId },
          orderBy: { createdAt: 'desc' },
          take,
          select: { id: true, sessionCount: true, totalCents: true, currency: true, status: true, createdAt: true },
        })
      : Promise.resolve([]),
    prisma.coachCourseSale.findMany({
      where: { buyerUserId: userId },
      orderBy: { createdAt: 'desc' },
      take,
      select: {
        id: true,
        grossCents: true,
        currency: true,
        status: true,
        paidAt: true,
        refundedAt: true,
        createdAt: true,
        course: { select: { title: true } },
      },
    }),
    email
      ? prisma.eventRegistration.findMany({
          where: { email, amountPaid: { gt: 0 } },
          orderBy: { createdAt: 'desc' },
          take,
          select: { id: true, amountPaid: true, status: true, createdAt: true, event: { select: { title: true } } },
        })
      : Promise.resolve([]),
    withRls(userId, owner.role, (tx) =>
      tx.ledgerTransaction.findMany({
        where: { OR: [{ senderId: userId }, { receiverId: userId }] },
        orderBy: { createdAt: 'desc' },
        take,
        select: { id: true, senderId: true, amount: true, type: true, status: true, description: true, createdAt: true },
      })
    ),
    prisma.coachProductOrder.findMany({
      where: { buyerUserId: userId, status: { notIn: ['PENDING', 'CANCELLED'] } },
      orderBy: { createdAt: 'desc' },
      take,
      select: { id: true, titleSnapshot: true, grossCents: true, taxCents: true, currency: true, status: true, paidAt: true, createdAt: true },
    }),
  ])

  const all: MemberTransaction[] = [
    ...orders.map((o) => ({
      id: `shop:${o.id}`,
      source: 'shop' as const,
      description: `Shop order #${o.orderNumber}`,
      amountCents: decimalToCents(o.total),
      currency: 'USD',
      direction: 'out' as const,
      status: mapPaymentStatus(o.paymentStatus),
      occurredAt: o.createdAt,
      reference: o.orderNumber,
    })),
    ...covenant.map((p) => ({
      id: `chatrestore:${p.id}`,
      source: 'chatrestore' as const,
      description: p.description?.trim() || 'ChatRestore plan',
      amountCents: decimalToCents(p.amount),
      currency: p.currency.toUpperCase(),
      direction: 'out' as const,
      status: mapPaymentStatus(p.status),
      occurredAt: p.createdAt,
      reference: null,
    })),
    ...escrow.map((e) => ({
      id: `coaching:${e.id}`,
      source: 'coaching' as const,
      description: e.retainerSubscriptionId ? 'Monthly coaching' : 'Coaching session',
      amountCents: Math.max(0, e.grossAmountSourceCents - e.discountCents),
      currency: e.sourceCurrency.toUpperCase(),
      direction: 'out' as const,
      status: mapPaymentStatus(e.status),
      occurredAt: e.createdAt,
      reference: null,
    })),
    ...packages.map((p) => ({
      id: `package:${p.id}`,
      source: 'package' as const,
      description: `Coaching package (${p.sessionCount} sessions)`,
      amountCents: p.totalCents,
      currency: p.currency.toUpperCase(),
      direction: 'out' as const,
      status: mapPaymentStatus(p.status),
      occurredAt: p.createdAt,
      reference: null,
    })),
    ...courseSales.map((s) => ({
      id: `course:${s.id}`,
      source: 'course' as const,
      description: `Course: ${s.course.title}`,
      amountCents: s.grossCents,
      currency: s.currency.toUpperCase(),
      direction: 'out' as const,
      status: mapPaymentStatus(s.status),
      occurredAt: s.paidAt ?? s.createdAt,
      reference: null,
    })),
    ...productOrders.map((o) => ({
      id: `service:${o.id}`,
      source: 'coaching' as const,
      description: `Service: ${o.titleSnapshot}`,
      // What she paid, tax included.
      amountCents: o.grossCents + o.taxCents,
      currency: o.currency.toUpperCase(),
      direction: 'out' as const,
      status: o.status === 'REFUNDED' ? ('refunded' as const) : ('completed' as const),
      occurredAt: o.paidAt ?? o.createdAt,
      reference: null,
    })),
    ...events.map((r) => ({
      id: `event:${r.id}`,
      source: 'event' as const,
      description: `Event ticket: ${r.event.title}`,
      amountCents: decimalToCents(r.amountPaid),
      currency: 'USD',
      direction: 'out' as const,
      status: r.status === 'pending_payment' ? ('pending' as const) : mapPaymentStatus(r.status),
      occurredAt: r.createdAt,
      reference: null,
    })),
    ...ledger.map((l) => ({
      id: `wallet:${l.id}`,
      source: 'wallet' as const,
      description: l.description?.trim() || ledgerLabel(l.type),
      amountCents: decimalToCents(l.amount),
      currency: 'USD',
      direction: l.senderId === userId ? ('out' as const) : ('in' as const),
      status: mapPaymentStatus(l.status),
      occurredAt: l.createdAt,
      reference: null,
    })),
  ]

  return all
    .filter((t) => t.amountCents > 0)
    .sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime())
    .slice(0, take)
}

/** Totals per currency for completed payments out, net of completed money in. */
export function netSpendByCurrency(rows: MemberTransaction[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const t of rows) {
    if (t.status !== 'completed') continue
    const sign = t.direction === 'out' ? 1 : -1
    out[t.currency] = (out[t.currency] ?? 0) + sign * t.amountCents
  }
  return out
}

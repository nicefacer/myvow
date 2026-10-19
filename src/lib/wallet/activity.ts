/**
 * Everything that moved a user's money, in and out, for the Earnings page
 * (owner decision 2026-10-14: Earnings shows all their transactions in and
 * out, the balance, withdrawals and transaction metrics).
 *
 * Two sources, merged and normalised:
 *   - the fiat WALLET (shop_seller_ledger): earnings released into it, shop
 *     refunds and reversals taken out, withdrawals to the bank, payments made
 *     from it, and admin adjustments;
 *   - what the user PAID BY CARD and never touched the wallet: shop orders,
 *     course purchases, coach service orders and coaching sessions, plus the
 *     refunds of those back to their card.
 *
 * Only the caller's own rows. A coaching session is labelled generically --
 * no service, coach or clinical detail -- and is matched by the user's own
 * pseudonymous subjectId, the same key the escrow ledger uses.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'

export type ActivityCategory = 'earning' | 'purchase' | 'refund' | 'withdrawal' | 'wallet-payment' | 'adjustment'

export type ActivityRow = {
  id: string
  at: Date
  direction: 'IN' | 'OUT'
  category: ActivityCategory
  label: string
  note: string | null
  /** Always positive; direction says which way it moved. */
  amountCents: number
  /** Where the money moved: inside the wallet, on the user's card, or to their bank. */
  via: 'wallet' | 'card' | 'bank'
  /** A wallet earning still inside its hold. */
  pending: boolean
}

export type MonthTotals = { month: string; inCents: number; outCents: number }

export type ActivityMetrics = {
  thisMonth: { inCents: number; outCents: number; netCents: number; count: number }
  allTime: { inCents: number; outCents: number; earnedCents: number; spentCents: number; withdrawnCents: number }
  /** Oldest first, the last `months` calendar months including this one. */
  byMonth: MonthTotals[]
}

const WALLET_LABEL: Record<string, { label: string; category: ActivityCategory; via: ActivityRow['via'] }> = {
  SALE: { label: 'Shop sale', category: 'earning', via: 'wallet' },
  SESSION_EARNING: { label: 'Session released from escrow', category: 'earning', via: 'wallet' },
  COURSE_EARNING: { label: 'Course sale released', category: 'earning', via: 'wallet' },
  SERVICE_EARNING: { label: 'Service order released', category: 'earning', via: 'wallet' },
  REFUND: { label: 'Shop sale refunded', category: 'refund', via: 'wallet' },
  EARNING_REVERSAL: { label: 'Earning refunded after release', category: 'refund', via: 'wallet' },
  CHARGEBACK: { label: 'Card dispute on a sale (chargeback)', category: 'refund', via: 'wallet' },
  CHARGEBACK_REVERSAL: { label: 'Card dispute won (returned to wallet)', category: 'refund', via: 'wallet' },
  WITHDRAWAL: { label: 'Withdrawal to your bank', category: 'withdrawal', via: 'bank' },
  WITHDRAWAL_RETURN: { label: 'Withdrawal returned to wallet', category: 'withdrawal', via: 'wallet' },
  ADMIN_DEBIT: { label: 'Debited by MyVow', category: 'adjustment', via: 'wallet' },
  ADMIN_CREDIT: { label: 'Credited by MyVow', category: 'adjustment', via: 'wallet' },
  PAYMENT: { label: 'Paid from wallet', category: 'wallet-payment', via: 'wallet' },
}

const CAP = 1000

/** Every money movement for the user, newest first. */
export async function moneyActivity(userId: string, now: Date = new Date()): Promise<ActivityRow[]> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { subjectId: true } })
  const [wallet, shopOrders, refundedItems, courses, services, sessions] = await Promise.all([
    prisma.shopSellerLedgerEntry.findMany({
      where: { sellerUserId: userId, walletKind: 'FIAT' },
      orderBy: { createdAt: 'desc' },
      take: CAP,
      select: { id: true, kind: true, amountCents: true, note: true, availableAt: true, createdAt: true },
    }),
    prisma.order.findMany({
      where: { userId, totalCents: { not: null }, paidAt: { not: null }, paymentStatus: { in: ['PAID', 'REFUNDED'] } },
      orderBy: { paidAt: 'desc' },
      take: CAP,
      select: { id: true, orderNumber: true, totalCents: true, paidAt: true },
    }),
    prisma.orderItem.findMany({
      where: { order: { userId }, refundedCents: { gt: 0 }, refundedAt: { not: null } },
      orderBy: { refundedAt: 'desc' },
      take: CAP,
      select: { id: true, refundedCents: true, refundedAt: true, product: { select: { name: true } }, order: { select: { orderNumber: true } } },
    }),
    prisma.coachCourseSale.findMany({
      where: { buyerUserId: userId, paidAt: { not: null }, status: { in: ['PAID', 'TRANSFERRED', 'REFUNDED'] } },
      orderBy: { paidAt: 'desc' },
      take: CAP,
      select: { id: true, grossCents: true, paidAt: true, refundedAt: true, course: { select: { title: true } } },
    }),
    prisma.coachProductOrder.findMany({
      where: { buyerUserId: userId, paidAt: { not: null }, status: { notIn: ['PENDING', 'CANCELLED'] } },
      orderBy: { paidAt: 'desc' },
      take: CAP,
      select: { id: true, titleSnapshot: true, grossCents: true, taxCents: true, paidAt: true, refundedAt: true },
    }),
    user
      ? prisma.escrowTransaction.findMany({
          where: { subjectId: user.subjectId, status: { not: 'PENDING_PAYMENT' } },
          orderBy: { createdAt: 'desc' },
          take: CAP,
          select: { id: true, grossAmountSourceCents: true, createdAt: true, refundedAt: true, refundedCents: true },
        })
      : Promise.resolve([]),
  ])

  const rows: ActivityRow[] = []
  for (const e of wallet) {
    const meta = WALLET_LABEL[e.kind] ?? { label: e.kind, category: 'adjustment' as const, via: 'wallet' as const }
    if (e.amountCents === 0) continue
    rows.push({
      id: `w:${e.id}`,
      at: e.createdAt,
      direction: e.amountCents > 0 ? 'IN' : 'OUT',
      category: meta.category,
      label: meta.label,
      note: e.note,
      amountCents: Math.abs(e.amountCents),
      via: meta.via,
      pending: e.amountCents > 0 && e.availableAt > now,
    })
  }
  for (const o of shopOrders) {
    rows.push(card(`o:${o.id}`, o.paidAt as Date, 'OUT', 'purchase', 'Shop order', o.orderNumber, o.totalCents as number))
  }
  for (const i of refundedItems) {
    rows.push(card(`oi:${i.id}`, i.refundedAt as Date, 'IN', 'refund', 'Shop refund to your card', `${i.product.name} (${i.order.orderNumber})`, i.refundedCents))
  }
  for (const c of courses) {
    rows.push(card(`c:${c.id}`, c.paidAt as Date, 'OUT', 'purchase', 'Course purchase', c.course.title, c.grossCents))
    if (c.refundedAt) rows.push(card(`cr:${c.id}`, c.refundedAt, 'IN', 'refund', 'Course refund to your card', c.course.title, c.grossCents))
  }
  for (const s of services) {
    const total = s.grossCents + s.taxCents
    rows.push(card(`s:${s.id}`, s.paidAt as Date, 'OUT', 'purchase', 'Coach service', s.titleSnapshot, total))
    if (s.refundedAt) rows.push(card(`sr:${s.id}`, s.refundedAt, 'IN', 'refund', 'Service refund to your card', s.titleSnapshot, total))
  }
  for (const x of sessions) {
    rows.push(card(`e:${x.id}`, x.createdAt, 'OUT', 'purchase', 'Coaching session', null, x.grossAmountSourceCents))
    if (x.refundedAt && x.refundedCents > 0) {
      rows.push(card(`er:${x.id}`, x.refundedAt, 'IN', 'refund', 'Session refund to your card', null, x.refundedCents))
    }
  }
  return rows.filter((r) => r.amountCents > 0).sort((a, b) => b.at.getTime() - a.at.getTime())
}

function card(
  id: string,
  at: Date,
  direction: ActivityRow['direction'],
  category: ActivityCategory,
  label: string,
  note: string | null,
  amountCents: number
): ActivityRow {
  return { id, at, direction, category, label, note, amountCents, via: 'card', pending: false }
}

function monthKey(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

/** This month, all time, and month-by-month in and out. Pure. */
export function activityMetrics(rows: ActivityRow[], now: Date = new Date(), months = 6): ActivityMetrics {
  const thisKey = monthKey(now)
  const byMonth: MonthTotals[] = []
  for (let i = months - 1; i >= 0; i -= 1) {
    byMonth.push({ month: monthKey(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1))), inCents: 0, outCents: 0 })
  }
  const index = new Map(byMonth.map((m, i) => [m.month, i]))
  const thisMonth = { inCents: 0, outCents: 0, netCents: 0, count: 0 }
  const allTime = { inCents: 0, outCents: 0, earnedCents: 0, spentCents: 0, withdrawnCents: 0 }

  for (const r of rows) {
    const key = monthKey(r.at)
    const signed = r.direction === 'IN' ? r.amountCents : -r.amountCents
    if (r.direction === 'IN') allTime.inCents += r.amountCents
    else allTime.outCents += r.amountCents
    if (r.category === 'earning') allTime.earnedCents += r.amountCents
    if (r.category === 'purchase' || r.category === 'wallet-payment') allTime.spentCents += r.amountCents
    if (r.category === 'withdrawal') allTime.withdrawnCents += -signed
    if (key === thisKey) {
      thisMonth.count += 1
      if (r.direction === 'IN') thisMonth.inCents += r.amountCents
      else thisMonth.outCents += r.amountCents
    }
    const m = index.get(key)
    if (m !== undefined) {
      if (r.direction === 'IN') byMonth[m].inCents += r.amountCents
      else byMonth[m].outCents += r.amountCents
    }
  }
  thisMonth.netCents = thisMonth.inCents - thisMonth.outCents
  return { thisMonth, allTime, byMonth }
}

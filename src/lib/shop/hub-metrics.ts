/**
 * The metrics strip on My Shop (owner decision 2026-10-14: My Shop is where a
 * user browses, searches and buys from the /shop digital market, creates and
 * sells their own digital products, and sees metrics of that activity).
 *
 * Only the caller's own activity: what they list, what they sold, what they
 * bought. Buyers are never named to a seller.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'

export type MyShopMetrics = {
  listings: { live: number; inReview: number; drafts: number }
  sales: { thisMonthCount: number; thisMonthCents: number; allTimeCount: number; allTimeCents: number }
  purchases: { orders: number; items: number; spentCents: number }
  topProduct: { name: string; sold: number } | null
}

const SOLD = { in: ['PAID', 'REFUNDED'] as ('PAID' | 'REFUNDED')[] }

export async function myShopMetrics(userId: string, now: Date = new Date()): Promise<MyShopMetrics> {
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
  const [byStatus, soldLines, boughtOrders, boughtItems] = await Promise.all([
    prisma.product.groupBy({ by: ['status'], where: { sellerUserId: userId }, _count: { _all: true } }),
    prisma.orderItem.findMany({
      where: { sellerUserId: userId, refundedAt: null, order: { paymentStatus: SOLD } },
      select: { productId: true, quantity: true, unitPriceCents: true, product: { select: { name: true } }, order: { select: { paidAt: true } } },
    }),
    prisma.order.aggregate({
      where: { userId, totalCents: { not: null }, paidAt: { not: null }, paymentStatus: SOLD },
      _count: { _all: true },
      _sum: { totalCents: true },
    }),
    prisma.orderItem.aggregate({
      where: { order: { userId, totalCents: { not: null }, paidAt: { not: null }, paymentStatus: SOLD } },
      _sum: { quantity: true },
    }),
  ])

  const count = (status: string) => byStatus.find((s) => s.status === status)?._count._all ?? 0
  const sales = { thisMonthCount: 0, thisMonthCents: 0, allTimeCount: 0, allTimeCents: 0 }
  const perProduct = new Map<string, { name: string; sold: number }>()
  for (const line of soldLines) {
    const cents = (line.unitPriceCents ?? 0) * line.quantity
    sales.allTimeCount += line.quantity
    sales.allTimeCents += cents
    if (line.order.paidAt && line.order.paidAt >= monthStart) {
      sales.thisMonthCount += line.quantity
      sales.thisMonthCents += cents
    }
    const p = perProduct.get(line.productId) ?? { name: line.product.name, sold: 0 }
    p.sold += line.quantity
    perProduct.set(line.productId, p)
  }
  const topProduct = [...perProduct.values()].sort((a, b) => b.sold - a.sold)[0] ?? null

  return {
    listings: { live: count('PUBLISHED'), inReview: count('PENDING_APPROVAL'), drafts: count('DRAFT') },
    sales,
    purchases: {
      orders: boughtOrders._count._all,
      items: boughtItems._sum.quantity ?? 0,
      spentCents: boughtOrders._sum.totalCents ?? 0,
    },
    topProduct,
  }
}

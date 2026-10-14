/**
 * A buyer's own shop purchases (Slice 23e): what they paid for, the download
 * for each digital item, and the shipping state of physical goods.
 *
 * The download link is /api/media/objects/<id>, which re-checks on every
 * request that this viewer holds a PAID, unrefunded order line for the
 * product (canReadMedia) -- the list here only decides what to show. A
 * refunded line shows no download.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'

export async function listBuyerShopOrders(userId: string, take = 50) {
  const orders = await prisma.order.findMany({
    where: { userId, totalCents: { not: null }, paymentStatus: { in: ['PAID', 'REFUNDED'] } },
    orderBy: { createdAt: 'desc' },
    take,
    select: {
      id: true,
      orderNumber: true,
      paymentStatus: true,
      fulfillmentStatus: true,
      carrier: true,
      trackingNumber: true,
      totalCents: true,
      taxCents: true,
      paidAt: true,
      createdAt: true,
      items: {
        select: {
          id: true,
          quantity: true,
          refundedAt: true,
          product: { select: { name: true, isPhysical: true, digitalMediaId: true } },
        },
      },
    },
  })
  return orders.map((o) => ({
    id: o.id,
    orderNumber: o.orderNumber,
    paymentStatus: o.paymentStatus,
    paidAt: o.paidAt ?? o.createdAt,
    totalCents: (o.totalCents ?? 0) + (o.taxCents ?? 0),
    shipping: o.items.some((i) => i.product.isPhysical)
      ? { status: o.fulfillmentStatus, carrier: o.carrier, trackingNumber: o.trackingNumber }
      : null,
    items: o.items.map((i) => ({
      id: i.id,
      name: i.product.name,
      quantity: i.quantity,
      refunded: i.refundedAt !== null,
      downloadHref:
        !i.product.isPhysical && i.product.digitalMediaId && i.refundedAt === null && o.paymentStatus === 'PAID'
          ? `/api/media/objects/${i.product.digitalMediaId}`
          : null,
    })),
  }))
}

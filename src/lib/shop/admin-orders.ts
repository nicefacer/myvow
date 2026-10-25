/**
 * Shop orders, as an admin runs them (Slice 23d): the list, shipping and
 * logistics for MyVow's physical goods, and refunds.
 *
 * Owner decisions: only MyVow ships physical goods, and an admin fills in the
 * logistics; a refund returns the PRODUCT PRICE only -- transaction fees are
 * kept -- and takes that amount back from the seller's balance.
 *
 * Tax: the sales tax Stripe charged on the refunded product line is returned
 * with it. States generally expect tax on a reversed sale to go back to the
 * buyer (the seller recovers it from the state, not the buyer's pocket); tax
 * on the kept transaction fees stays with them.
 *
 * Refunds are per order line, so a cart that mixed several sellers' products
 * can be refunded one line at a time. The seller debit is a new REFUND ledger
 * entry (the ledger is append-only). If the sale is still inside its hold,
 * the debit matures with it, so it cancels within "pending" rather than
 * briefly pushing the available balance below zero.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type Stripe from 'stripe'
import type { FulfillmentStatus } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { CourseBuilderError as HttpError } from '@/lib/course-builder/errors'
import { getIdentities } from '@/lib/identity'
import { notify } from '@/lib/notifications/notify'
import { lockWallets, WALLET_TX_OPTIONS } from '@/lib/wallet/lock'
import { refundableCents } from './pricing'

export interface RefundStripe {
  createRefund(params: Stripe.RefundCreateParams, idempotencyKey: string): Promise<{ id: string }>
}

export async function liveRefundStripe(): Promise<RefundStripe> {
  const { stripe } = await import('@/lib/stripe')
  return { createRefund: (p, key) => stripe.refunds.create(p, { idempotencyKey: key }) }
}

/** Paid and refunded shop orders, newest first, with what an admin needs to fulfil and refund them. */
export async function listShopOrders(take = 100) {
  const orders = await prisma.order.findMany({
    where: { totalCents: { not: null }, paymentStatus: { in: ['PAID', 'REFUNDED'] } },
    orderBy: { createdAt: 'desc' },
    take,
    select: {
      id: true,
      orderNumber: true,
      userId: true,
      guestEmail: true,
      paymentStatus: true,
      fulfillmentStatus: true,
      carrier: true,
      trackingNumber: true,
      shippedDate: true,
      deliveredDate: true,
      shippingAddress: true,
      productsCents: true,
      shippingCents: true,
      adminFeeCents: true,
      processingFeeCents: true,
      taxCents: true,
      totalCents: true,
      paidAt: true,
      createdAt: true,
      items: {
        select: {
          id: true,
          quantity: true,
          unitPriceCents: true,
          sellerUserId: true,
          refundedCents: true,
          refundedAt: true,
          product: { select: { name: true, isPhysical: true } },
        },
      },
    },
  })
  // Admins may see who bought and who sold; names come from the sealed
  // identity record, never the User row.
  const people = await getIdentities([
    ...orders.map((o) => o.userId).filter((id): id is string => Boolean(id)),
    ...orders.flatMap((o) => o.items.map((i) => i.sellerUserId)).filter((id): id is string => Boolean(id)),
  ])
  const nameOf = (id: string | null) => {
    if (!id) return null
    const p = people.get(id)
    return p ? `${p.firstName} ${p.lastName}`.trim() : null
  }
  return orders.map((o) => ({
    ...o,
    buyerName: nameOf(o.userId) ?? o.guestEmail ?? 'Guest',
    hasPhysical: o.items.some((i) => i.product.isPhysical),
    items: o.items.map((i) => ({ ...i, sellerName: i.sellerUserId ? (nameOf(i.sellerUserId) ?? 'Seller') : 'MyVow' })),
  }))
}

const NEXT: Record<FulfillmentStatus, FulfillmentStatus[]> = {
  PENDING: ['PROCESSING', 'SHIPPED', 'CANCELLED'],
  PROCESSING: ['SHIPPED', 'CANCELLED'],
  SHIPPED: ['DELIVERED'],
  DELIVERED: [],
  CANCELLED: [],
}

/** Logistics for a paid order containing physical goods. */
export async function updateFulfilment(
  orderId: string,
  input: { status?: FulfillmentStatus; carrier?: string | null; trackingNumber?: string | null },
  now: Date = new Date()
) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { id: true, userId: true, paymentStatus: true, fulfillmentStatus: true, orderNumber: true, items: { select: { product: { select: { isPhysical: true } } } } },
  })
  if (!order) throw new HttpError(404, 'Order not found.')
  if (!order.items.some((i) => i.product.isPhysical)) throw new HttpError(409, 'This order has nothing to ship.')
  if (order.paymentStatus !== 'PAID') throw new HttpError(409, 'Only a paid order can be fulfilled.')
  if (input.status && input.status !== order.fulfillmentStatus && !NEXT[order.fulfillmentStatus].includes(input.status)) {
    throw new HttpError(409, `An order that is ${order.fulfillmentStatus.toLowerCase()} cannot become ${input.status.toLowerCase()}.`)
  }
  if (input.status === 'SHIPPED' && !(input.carrier ?? '').trim()) throw new HttpError(400, 'Enter the carrier when marking an order shipped.')

  const updated = await prisma.order.update({
    where: { id: order.id },
    data: {
      ...(input.carrier !== undefined ? { carrier: input.carrier?.trim() || null } : {}),
      ...(input.trackingNumber !== undefined ? { trackingNumber: input.trackingNumber?.trim() || null } : {}),
      ...(input.status ? { fulfillmentStatus: input.status } : {}),
      ...(input.status === 'SHIPPED' ? { shippedDate: now } : {}),
      ...(input.status === 'DELIVERED' ? { deliveredDate: now } : {}),
    },
    select: { fulfillmentStatus: true, carrier: true, trackingNumber: true },
  })
  if (input.status === 'SHIPPED' && order.userId) {
    try {
      await notify({
        userId: order.userId,
        category: 'billing',
        title: 'Your order has shipped',
        message: `Order ${order.orderNumber} is on its way${updated.carrier ? ` with ${updated.carrier}` : ''}.`,
        link: '/client/dashboard/service-orders',
      })
    } catch {
      console.warn('[shop] shipping notification failed')
    }
  }
  return updated
}

/**
 * Refunds one order line: the product price only (owner decision), through
 * Stripe, idempotently, and takes it back from the line's seller.
 */
export async function refundLine(orderItemId: string, stripeApi: RefundStripe, now: Date = new Date()) {
  const item = await prisma.orderItem.findUnique({
    where: { id: orderItemId },
    select: {
      id: true,
      quantity: true,
      unitPriceCents: true,
      taxCents: true,
      refundedCents: true,
      refundedAt: true,
      sellerUserId: true,
      order: { select: { id: true, userId: true, orderNumber: true, paymentStatus: true, transactionId: true } },
    },
  })
  if (!item) throw new HttpError(404, 'Order line not found.')
  if (item.refundedAt) return { refundedCents: 0, alreadyRefunded: true }
  if (item.order.paymentStatus !== 'PAID') throw new HttpError(409, 'Only a paid order can be refunded.')
  if (!item.order.transactionId || item.unitPriceCents == null) throw new HttpError(409, 'This order has no recorded payment to refund.')
  const amount = refundableCents({ unitPriceCents: item.unitPriceCents, quantity: item.quantity, refundedCents: item.refundedCents })
  if (amount <= 0) return { refundedCents: 0, alreadyRefunded: true }

  // The buyer also gets back the tax charged on this line (see the header).
  const taxBack = Math.max(0, item.taxCents)
  // Stripe deduplicates on this key, so a repeated click refunds once.
  await stripeApi.createRefund({ payment_intent: item.order.transactionId, amount: amount + taxBack }, `shop-refund-${item.id}`)

  await prisma.$transaction(async (tx) => {
    const marked = await tx.orderItem.updateMany({
      where: { id: item.id, refundedAt: null },
      data: { refundedAt: now, refundedCents: item.refundedCents + amount },
    })
    if (marked.count === 0) return
    if (item.sellerUserId) {
      // A card dispute on this line may already have taken the money back from
      // the seller (src/lib/money/chargeback.ts); only what it has not is taken
      // here, so one transaction is never debited twice. Under the wallet lock
      // a chargeback takes too, so the two cannot both read "not yet taken".
      await lockWallets(tx, [item.sellerUserId])
      const disputed = await tx.shopSellerLedgerEntry.aggregate({
        where: { disputedSaleRef: `shop-item:${item.id}`, kind: { in: ['CHARGEBACK', 'CHARGEBACK_REVERSAL'] } },
        _sum: { amountCents: true },
      })
      const debit = amount - Math.min(amount, Math.max(0, -(disputed._sum.amountCents ?? 0)))
      if (debit > 0) {
        const sale = await tx.shopSellerLedgerEntry.findUnique({
          where: { orderItemId_kind: { orderItemId: item.id, kind: 'SALE' } },
          select: { availableAt: true },
        })
        await tx.shopSellerLedgerEntry.create({
          data: {
            sellerUserId: item.sellerUserId,
            kind: 'REFUND',
            amountCents: -debit,
            orderItemId: item.id,
            // Inside the hold, the debit matures with the sale it cancels.
            availableAt: sale && sale.availableAt > now ? sale.availableAt : now,
          },
        })
      }
    }
    const open = await tx.orderItem.count({ where: { orderId: item.order.id, refundedAt: null } })
    if (open === 0) await tx.order.update({ where: { id: item.order.id }, data: { paymentStatus: 'REFUNDED' } })
  }, WALLET_TX_OPTIONS)

  if (item.order.userId) {
    try {
      await notify({
        userId: item.order.userId,
        category: 'billing',
        title: 'Refund issued',
        message: `A refund for order ${item.order.orderNumber} is on its way.`,
        link: '/client/dashboard/service-orders',
      })
    } catch {
      console.warn('[shop] refund notification failed')
    }
  }
  return { refundedCents: amount, taxRefundedCents: taxBack, alreadyRefunded: false }
}

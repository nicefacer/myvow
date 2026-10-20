/**
 * The self-service digital refund (plan task A3; decision D7, resolution R3,
 * amendment M7).
 *
 * A digital product is refundable for 7 hours after purchase and final
 * afterwards. Inside that window the refund is IMMEDIATE and needs no claim,
 * no staff and no Friday: the money has not cleared, no seller has been paid,
 * and making a buyer wait nine days for a download they bought by mistake is
 * how a chargeback gets raised. That is resolution R3, and it is the one
 * refund path in the system that does not go through the weekly queue.
 *
 * What it refuses matters as much as what it allows:
 *
 *   PAST THE WINDOW. Final, with the hour it passed named, so the answer does
 *   not read as arbitrary.
 *   A PURCHASE MADE BEFORE THE POLICY TOOK EFFECT. Not decided here at all.
 *   Those buyers were promised 14 days and keep it, so they are sent to a
 *   person rather than told "final" by a rule that did not exist when they
 *   paid (digitalRefundable returns 'earlier-policy' for exactly this).
 *   A PHYSICAL ITEM. A different policy, 30 days and a return, and not
 *   something a button can decide.
 *   ANYBODY BUT THE BUYER. The route checks the session; this checks the row.
 *
 * It does not reimplement a refund either: refundLine and refundSale do the
 * money, and this decides whether they may be called and records that they
 * were. The record is a RefundRequest already SENT -- so one table answers
 * "what refunds has this buyer had", whether they came from a claim, a
 * settlement or this button.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import { digitalRefundable } from '@/lib/money/refund-policy'
import { recordSentRefund } from '@/lib/money/refund-queue'

export type DigitalSurface = 'SHOP_ITEM' | 'COURSE_SALE'

export class DigitalRefundRefused extends Error {
  readonly status: number
  readonly code: 'NOT_FOUND' | 'NOT_YOURS' | 'NOT_DIGITAL' | 'FINAL' | 'EARLIER_POLICY' | 'ALREADY_REFUNDED' | 'UNPAID'

  constructor(code: DigitalRefundRefused['code'], status: number, message: string) {
    super(message)
    this.name = 'DigitalRefundRefused'
    this.code = code
    this.status = status
  }
}

/** The refund paths, injected so a test never reaches a payment processor. */
export interface DigitalRefundSenders {
  shopItem(input: { orderItemId: string }): Promise<void>
  courseSale(input: { saleId: string }): Promise<void>
}

export function liveDigitalRefundSenders(now: Date): DigitalRefundSenders {
  return {
    async shopItem({ orderItemId }) {
      const { refundLine, liveRefundStripe } = await import('@/lib/shop/admin-orders')
      await refundLine(orderItemId, await liveRefundStripe(), now)
    },
    async courseSale({ saleId }) {
      const { refundSale, liveStripe } = await import('@/lib/course-builder/sales')
      // The policy, not a person, authorised this one; refundSale only checks
      // that its caller is allowed to refund at all.
      await refundSale({ userId: 'system:digital-window', role: 'ADMIN' } as never, saleId, await liveStripe(), now)
    },
  }
}

type Target = {
  purchasedAt: Date
  buyerUserId: string | null
  sellerUserId: string | null
  priceCents: number
  retainedFeeCents: number
  currency: string
}

/**
 * Refunds a digital purchase inside its window, or explains why not.
 *
 * The order is deliberate: the money is refunded FIRST and recorded second. A
 * record written first would claim a refund that might not have happened, and
 * that is the worse of the two failures -- the surface path is idempotent and
 * carries its own refunded state, so a record that fails to write can be
 * recovered from the purchase itself.
 */
export async function refundDigitalPurchase(input: {
  surface: DigitalSurface
  surfaceId: string
  /** The signed-in user, who must be the buyer. */
  userId: string
  now?: Date
  senders?: DigitalRefundSenders
}): Promise<{ refundId: string; refundCents: number; retainedFeeCents: number; alreadyRefunded: boolean }> {
  const now = input.now ?? new Date()
  const target =
    input.surface === 'SHOP_ITEM'
      ? await shopLine(input.surfaceId)
      : await courseSale(input.surfaceId)

  if (target.buyerUserId !== input.userId) {
    // The same answer as a missing row, deliberately: a stranger probing ids
    // learns nothing about what exists.
    throw new DigitalRefundRefused('NOT_YOURS', 404, 'That purchase is not on your account.')
  }

  const verdict = digitalRefundable({ purchasedAt: target.purchasedAt, now })
  if (verdict.outcome === 'earlier-policy') {
    throw new DigitalRefundRefused(
      'EARLIER_POLICY',
      409,
      'This purchase was made under our earlier refund policy, which gave you longer than the current ' +
        'window. We honour the terms you bought under, so this one is decided by a person rather than ' +
        'by this button: write to support and we will deal with it.'
    )
  }
  if (verdict.outcome === 'final') {
    throw new DigitalRefundRefused(
      'FINAL',
      409,
      `This digital purchase became final at ${verdict.finalAt.toISOString()}, which is the refund window ` +
        'stated in the refund policy. If something is wrong with the item itself, write to support: a ' +
        'faulty or misdescribed item is a different matter from changing your mind.'
    )
  }

  const senders = input.senders ?? liveDigitalRefundSenders(now)
  if (input.surface === 'SHOP_ITEM') await senders.shopItem({ orderItemId: input.surfaceId })
  else await senders.courseSale({ saleId: input.surfaceId })

  const recorded = await recordSentRefund({
    surface: input.surface,
    surfaceId: input.surfaceId,
    buyerUserId: input.userId,
    sellerUserId: target.sellerUserId,
    refundBps: 10_000,
    refundCents: target.priceCents,
    retainedFeeCents: target.retainedFeeCents,
    currency: target.currency,
    disputeClaimId: null,
    agreedAt: now,
    sentAt: now,
  })

  console.info('[money] a digital purchase was refunded inside its window', {
    surface: input.surface,
    refundId: recorded.refundId,
    alreadyRecorded: recorded.alreadyRecorded,
  })
  return {
    refundId: recorded.refundId,
    refundCents: target.priceCents,
    retainedFeeCents: target.retainedFeeCents,
    alreadyRefunded: recorded.alreadyRecorded,
  }
}

/**
 * A shop line, and the transaction fee it carries.
 *
 * The admin fee is recorded ON THE LINE, frozen at checkout, so that figure is
 * read rather than worked out. The processor fee is charged once for the whole
 * basket, so a line of several carries its share of it by line value -- which
 * is how it was loaded on in the first place (spec A1, every fee comes from
 * the buyer).
 *
 * The figure is only ever REPORTED: refundLine returns the line price and its
 * tax and keeps the fees, which is exactly what the policy says happens. Get
 * this wrong and a receipt misstates what was kept; it cannot move the wrong
 * money.
 */
async function shopLine(orderItemId: string): Promise<Target> {
  const item = await prisma.orderItem.findUnique({
    where: { id: orderItemId },
    select: {
      id: true,
      quantity: true,
      unitPriceCents: true,
      adminFeeCents: true,
      refundedAt: true,
      sellerUserId: true,
      product: { select: { isPhysical: true } },
      order: {
        select: {
          userId: true,
          paidAt: true,
          createdAt: true,
          paymentStatus: true,
          processingFeeCents: true,
          items: { select: { unitPriceCents: true, quantity: true } },
        },
      },
    },
  })
  if (!item) throw new DigitalRefundRefused('NOT_FOUND', 404, 'That purchase is not on your account.')
  if (item.product.isPhysical) {
    throw new DigitalRefundRefused(
      'NOT_DIGITAL',
      409,
      'This is a physical item, and it is covered by the 30-day return instead. Start a return from the ' +
        'order and send the item back; the refund follows when it arrives.'
    )
  }
  if (item.order.paymentStatus !== 'PAID') {
    throw new DigitalRefundRefused('UNPAID', 409, 'This order has not been paid, so there is nothing to refund.')
  }
  if (item.refundedAt) {
    throw new DigitalRefundRefused('ALREADY_REFUNDED', 409, 'This purchase has already been refunded.')
  }

  const lineCents = (item.unitPriceCents ?? 0) * item.quantity
  const basketCents = item.order.items.reduce((sum, l) => sum + (l.unitPriceCents ?? 0) * l.quantity, 0)
  const processing = item.order.processingFeeCents ?? 0
  const retainedFeeCents =
    item.adminFeeCents + (basketCents > 0 ? Math.floor((processing * lineCents) / basketCents) : 0)

  return {
    // paidAt is when the charge settled, which is when the window starts. An
    // older order without it falls back to its creation, which is earlier, so
    // the window can only be shorter and never longer than the buyer was
    // promised.
    purchasedAt: item.order.paidAt ?? item.order.createdAt,
    buyerUserId: item.order.userId,
    sellerUserId: item.sellerUserId,
    priceCents: lineCents,
    retainedFeeCents,
    currency: 'USD',
  }
}

async function courseSale(saleId: string): Promise<Target> {
  const sale = await prisma.coachCourseSale.findUnique({
    where: { id: saleId },
    select: {
      status: true,
      paidAt: true,
      createdAt: true,
      grossCents: true,
      platformTakeCents: true,
      currency: true,
      buyerUserId: true,
      // CoachCourseSale carries counselorId with no relation, so the coach's
      // user id is a second lookup, as it is in chargeback.ts.
      counselorId: true,
    },
  })
  if (!sale) throw new DigitalRefundRefused('NOT_FOUND', 404, 'That purchase is not on your account.')
  if (sale.status === 'REFUNDED') {
    throw new DigitalRefundRefused('ALREADY_REFUNDED', 409, 'This purchase has already been refunded.')
  }
  if (sale.status !== 'PAID' && sale.status !== 'TRANSFERRED') {
    throw new DigitalRefundRefused('UNPAID', 409, 'This purchase has not been paid, so there is nothing to refund.')
  }
  const coach = await prisma.counselor.findUnique({
    where: { id: sale.counselorId },
    select: { userId: true },
  })
  return {
    purchasedAt: sale.paidAt ?? sale.createdAt,
    buyerUserId: sale.buyerUserId,
    sellerUserId: coach?.userId ?? null,
    // A course price is the whole charge, and the platform's commission is
    // inside it rather than loaded on top, so there is no separate transaction
    // fee to retain. The buyer gets the price back.
    priceCents: sale.grossCents,
    retainedFeeCents: 0,
    currency: sale.currency,
  }
}

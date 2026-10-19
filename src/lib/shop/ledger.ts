/**
 * The seller balance (Slice 23). Owner decisions 2026-10-13: MyVow collects
 * every payment; the product price of each sold line is credited to its
 * seller's balance as soon as payment settles, becomes withdrawable after a
 * refund hold, and the seller withdraws whenever they choose.
 *
 * The balance is a SUM over shop_seller_ledger, an append-only table (a
 * database trigger rejects UPDATE and DELETE). Nothing here edits an amount:
 * a refund or a failed withdrawal is a new, opposite entry.
 *
 * A seller sees only their own entries, sales and products. Buyers are never
 * named to a seller: a digital sale needs no buyer identity on the seller's
 * side, and the shop has no business handing one out.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import { clearsAt, digitalClearingDays } from '@/lib/money/clearing'

/**
 * The environment the digital-sale clearing window is read from. An operator
 * who set the older SHOP_EARNING_HOLD_DAYS keeps that window; MONEY_DIGITAL_CLEARING_DAYS
 * wins when both are set.
 */
function digitalClearingEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  if (env.MONEY_DIGITAL_CLEARING_DAYS === undefined && env.SHOP_EARNING_HOLD_DAYS !== undefined) {
    return { ...env, MONEY_DIGITAL_CLEARING_DAYS: env.SHOP_EARNING_HOLD_DAYS }
  }
  return env
}

/**
 * Days after payment before a sale can be withdrawn. The hold used to be 7
 * days so a refund was still possible; decision D7 now closes the refund
 * window after 7 hours, so a digital sale clears the same day (default 0, see
 * src/lib/money/clearing.ts). SHOP_EARNING_HOLD_DAYS is still honoured.
 */
export function shopEarningHoldDays(env: NodeJS.ProcessEnv = process.env): number {
  return digitalClearingDays(digitalClearingEnv(env))
}

/**
 * Credits each seller line of a PAID order: the product price, nothing
 * deducted. Idempotent -- one SALE per order line is enforced by a unique
 * index, so a redelivered webhook credits nothing twice. MyVow's own lines
 * (no seller) are not credited to anyone.
 */
export async function creditSales(orderId: string, paidAt: Date = new Date()): Promise<number> {
  const items = await prisma.orderItem.findMany({
    where: { orderId, sellerUserId: { not: null }, unitPriceCents: { not: null }, order: { paymentStatus: 'PAID' } },
    select: { id: true, sellerUserId: true, unitPriceCents: true, quantity: true },
  })
  if (items.length === 0) return 0
  const availableAt = clearsAt('DIGITAL_SALE', paidAt, digitalClearingEnv(process.env))
  const res = await prisma.shopSellerLedgerEntry.createMany({
    data: items.map((i) => ({
      sellerUserId: i.sellerUserId as string,
      kind: 'SALE' as const,
      amountCents: (i.unitPriceCents as number) * i.quantity,
      orderItemId: i.id,
      availableAt,
    })),
    skipDuplicates: true,
  })
  return res.count
}

export type SellerBalance = {
  /** Withdrawable now (can be negative after a refund of withdrawn money). */
  availableCents: number
  /** Sales still inside the refund hold. */
  pendingCents: number
  /** Everything earned (shop sales, released sessions, courses, services), before refunds. */
  lifetimeSalesCents: number
  /** Refunds, earnings taken back after release, and card-dispute chargebacks (net of any won). */
  refundedCents: number
  withdrawnCents: number
  /** Taken by an admin for money owed to MyVow, less admin credits. */
  adjustedCents: number
  /** Spent inside MyVow from the wallet (e.g. boosts). */
  spentCents: number
  /** When the next pending sale becomes available, if any. */
  nextAvailableAt: Date | null
}

export async function sellerBalance(sellerUserId: string, now: Date = new Date()): Promise<SellerBalance> {
  // The fiat wallet only; a crypto wallet (later) keeps its own balance.
  const entries = await prisma.shopSellerLedgerEntry.findMany({
    where: { sellerUserId, walletKind: 'FIAT' },
    select: { kind: true, amountCents: true, availableAt: true },
  })
  let availableCents = 0
  let pendingCents = 0
  let lifetimeSalesCents = 0
  let refundedCents = 0
  let withdrawnCents = 0
  let adjustedCents = 0
  let spentCents = 0
  let nextAvailableAt: Date | null = null
  for (const e of entries) {
    if (e.availableAt <= now) availableCents += e.amountCents
    else {
      pendingCents += e.amountCents
      if (e.kind === 'SALE' && (!nextAvailableAt || e.availableAt < nextAvailableAt)) nextAvailableAt = e.availableAt
    }
    if (e.kind === 'SALE' || e.kind === 'SESSION_EARNING' || e.kind === 'COURSE_EARNING' || e.kind === 'SERVICE_EARNING') {
      lifetimeSalesCents += e.amountCents
    }
    // A chargeback is money taken back like a refund, and a won dispute gives it
    // back (positive), so both sit with refunds and the identity
    // available + pending = lifetime - refunded - withdrawn - adjusted - spent holds.
    if (e.kind === 'REFUND' || e.kind === 'EARNING_REVERSAL' || e.kind === 'CHARGEBACK' || e.kind === 'CHARGEBACK_REVERSAL') {
      refundedCents += -e.amountCents
    }
    if (e.kind === 'WITHDRAWAL') withdrawnCents += -e.amountCents
    if (e.kind === 'WITHDRAWAL_RETURN') withdrawnCents -= e.amountCents
    if (e.kind === 'ADMIN_DEBIT' || e.kind === 'ADMIN_CREDIT') adjustedCents += -e.amountCents
    if (e.kind === 'PAYMENT') spentCents += -e.amountCents
  }
  return { availableCents, pendingCents, lifetimeSalesCents, refundedCents, withdrawnCents, adjustedCents, spentCents, nextAvailableAt }
}

/** A seller's own sold lines, newest first. No buyer identity. */
export async function listSellerSales(sellerUserId: string, take = 100) {
  const items = await prisma.orderItem.findMany({
    where: { sellerUserId, order: { paymentStatus: { in: ['PAID', 'REFUNDED'] } } },
    orderBy: { order: { paidAt: 'desc' } },
    take,
    select: {
      id: true,
      quantity: true,
      unitPriceCents: true,
      refundedAt: true,
      product: { select: { name: true, slug: true } },
      order: { select: { orderNumber: true, paidAt: true, createdAt: true } },
    },
  })
  return items.map((i) => ({
    id: i.id,
    productName: i.product.name,
    productSlug: i.product.slug,
    orderNumber: i.order.orderNumber,
    soldAt: i.order.paidAt ?? i.order.createdAt,
    quantity: i.quantity,
    earningCents: (i.unitPriceCents ?? 0) * i.quantity,
    refunded: i.refundedAt !== null,
  }))
}

/** A seller's own listings, any status, newest first. */
export async function listSellerProducts(sellerUserId: string) {
  const products = await prisma.product.findMany({
    where: { sellerUserId },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      name: true,
      slug: true,
      status: true,
      price: true,
      salePrice: true,
      category: true,
      digitalMediaId: true,
      createdAt: true,
      _count: { select: { orderItems: { where: { order: { paymentStatus: 'PAID' } } } } },
    },
  })
  return products.map(({ _count, ...p }) => ({ ...p, paidSales: _count.orderItems }))
}

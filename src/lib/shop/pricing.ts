/**
 * Model A, the shop's price arithmetic (Slice 23, owner decisions 2026-10-13).
 * Pure: no database, no environment except through the explicit `rate`
 * argument, no network -- so every number a buyer sees can be tested.
 *
 *   buyer pays       = products + shipping + admin fee + processing (+ tax)
 *   transaction fees = admin fee + processing
 *   seller gets      = the product price, untouched
 *   refund           = the product price only; transaction fees are kept
 *
 * Processing is computed from Stripe's published rate and GROSSED UP, so that
 * after Stripe takes `pct` of the whole charge plus `fixed`, MyVow still holds
 * products + shipping + admin fee in full:
 *
 *   charge = ceil((base + fixed) / (1 - pct)),  processing = charge - base
 *
 * The fixed part applies once per charge, so a cart is priced as one charge;
 * a product page shows what that product costs bought on its own.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

export type ShopFee = { kind: 'PERCENT' | 'FLAT'; amount: number }
export type ProcessingRate = { percentBps: number; fixedCents: number }

/** Stripe's published card rate. Overridable per deployment; see processingRate(). */
export const DEFAULT_PROCESSING_RATE: ProcessingRate = { percentBps: 290, fixedCents: 30 }

export function processingRate(env: NodeJS.ProcessEnv = process.env): ProcessingRate {
  const read = (name: string, fallback: number, max: number) => {
    const v = Number.parseInt(env[name] ?? '', 10)
    return Number.isInteger(v) && v >= 0 && v <= max ? v : fallback
  }
  return {
    percentBps: read('SHOP_PROCESSING_PERCENT_BPS', DEFAULT_PROCESSING_RATE.percentBps, 2000),
    fixedCents: read('SHOP_PROCESSING_FIXED_CENTS', DEFAULT_PROCESSING_RATE.fixedCents, 500),
  }
}

/** A Prisma Decimal, number or numeric string in dollars -> integer cents. */
export function toCents(value: unknown): number {
  const n = Number(typeof value === 'object' && value !== null ? String(value) : value)
  if (!Number.isFinite(n)) return 0
  return Math.round(n * 100)
}

/** MyVow's admin fee on ONE unit of a product. No fee set means none charged. */
export function adminFeePerUnit(unitPriceCents: number, fee: ShopFee | null): number {
  if (!fee || unitPriceCents <= 0) return 0
  return fee.kind === 'PERCENT' ? Math.round((unitPriceCents * fee.amount) / 10_000) : fee.amount
}

/** The processing fee that makes a charge of `baseCents` net out to baseCents after Stripe. */
export function processingFee(baseCents: number, rate: ProcessingRate): number {
  if (baseCents <= 0) return 0
  const charge = Math.ceil((baseCents + rate.fixedCents) / (1 - rate.percentBps / 10_000))
  return charge - baseCents
}

export type QuoteLine = {
  productId: string
  /** NULL is MyVow itself. */
  sellerUserId: string | null
  unitPriceCents: number
  quantity: number
  /** Physical goods only; 0 for digital. */
  shippingPerUnitCents: number
}

export type QuotedLine = QuoteLine & { productCents: number; shippingCents: number; adminFeeCents: number }

export type Quote = {
  lines: QuotedLine[]
  productsCents: number
  shippingCents: number
  adminFeeCents: number
  processingFeeCents: number
  /** Admin fee + processing: what the buyer sees as "transaction fees". */
  transactionFeesCents: number
  /** Everything except tax, which Stripe adds at checkout where it applies. */
  totalCents: number
}

export function quote(lines: QuoteLine[], fee: ShopFee | null, rate: ProcessingRate): Quote {
  const quoted: QuotedLine[] = lines.map((l) => ({
    ...l,
    productCents: l.unitPriceCents * l.quantity,
    shippingCents: l.shippingPerUnitCents * l.quantity,
    adminFeeCents: adminFeePerUnit(l.unitPriceCents, fee) * l.quantity,
  }))
  const productsCents = quoted.reduce((s, l) => s + l.productCents, 0)
  const shippingCents = quoted.reduce((s, l) => s + l.shippingCents, 0)
  const adminFeeCents = quoted.reduce((s, l) => s + l.adminFeeCents, 0)
  const processingFeeCents = processingFee(productsCents + shippingCents + adminFeeCents, rate)
  return {
    lines: quoted,
    productsCents,
    shippingCents,
    adminFeeCents,
    processingFeeCents,
    transactionFeesCents: adminFeeCents + processingFeeCents,
    totalCents: productsCents + shippingCents + adminFeeCents + processingFeeCents,
  }
}

/**
 * The price a product page shows (owner decision): the product price plus
 * transaction fees, for one unit bought on its own. Shipping is shown
 * separately, and tax is added at checkout where it applies.
 */
export function displayPriceCents(unitPriceCents: number, fee: ShopFee | null, rate: ProcessingRate): number {
  const admin = adminFeePerUnit(unitPriceCents, fee)
  return unitPriceCents + admin + processingFee(unitPriceCents + admin, rate)
}

/** What a refund of one line returns: the product price not yet refunded. */
export function refundableCents(line: { unitPriceCents: number; quantity: number; refundedCents: number }): number {
  return Math.max(0, line.unitPriceCents * line.quantity - line.refundedCents)
}

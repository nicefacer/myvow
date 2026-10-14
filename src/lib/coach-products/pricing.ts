/**
 * Pure pricing maths for coach storefront products.
 *
 * Everything here is integer minor units in, integer minor units out — the same
 * contract as CoachService.priceCents. No floats for money, no rounding
 * surprises, and no reading of a platform fee (that lives in the escrow module,
 * src/lib/escrow/money.ts, and is never duplicated here).
 *
 * These functions are deliberately free of Prisma types so they can be unit
 * tested in isolation and reused by both the wizard and the public page.
 */

import { TIER_ORDER, type PackageTier } from './enums'

export interface PackagePricing {
  tier: PackageTier
  priceCents: number
  /** Struck-through "was" price shown beside the sale price. */
  originalPriceCents?: number | null
  /** Drives the "% OFF" badge; the sale price is priceCents. */
  discountPercent?: number | null
  discountEndsAt?: Date | null
}

/**
 * Is a package's advertised discount currently live?
 *
 * A discount counts as active only when it has a positive percent AND either no
 * end date or an end date still in the future. A percent with a past end date
 * is treated as expired: the badge disappears, the price stands on its own.
 */
export function discountActive(pkg: PackagePricing, now: Date = new Date()): boolean {
  if (!pkg.discountPercent || pkg.discountPercent <= 0) return false
  if (!pkg.discountEndsAt) return true
  return pkg.discountEndsAt.getTime() > now.getTime()
}

/**
 * The price a customer actually pays for a package, in minor units.
 *
 * priceCents is always the current asking price. originalPriceCents, when set,
 * is only the "was" figure shown struck through — it is never what they pay. So
 * the effective price is simply priceCents; this helper exists so callers never
 * have to remember that and never accidentally charge the original.
 */
export function effectivePriceCents(pkg: PackagePricing): number {
  return Math.max(0, Math.round(pkg.priceCents))
}

/**
 * The lowest effective price across a product's packages, for the "From $X"
 * headline. Returns null when the product has no packages (nothing to price).
 */
export function fromPriceCents(packages: PackagePricing[]): number | null {
  if (packages.length === 0) return null
  return packages.reduce(
    (min, pkg) => Math.min(min, effectivePriceCents(pkg)),
    Number.POSITIVE_INFINITY
  )
}

/** Packages in tier order (BASIC, STANDARD, PREMIUM), regardless of input order. */
export function orderPackages<T extends { tier: PackageTier }>(packages: T[]): T[] {
  return [...packages].sort((a, b) => TIER_ORDER[a.tier] - TIER_ORDER[b.tier])
}

/**
 * Format minor units as a currency string for display, e.g. 7500 -> "$75.00".
 * Falls back to a plain "$" prefix if the currency code is not one Intl knows.
 */
export function formatPriceCents(cents: number, currency = 'USD'): string {
  const amount = cents / 100
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency }).format(amount)
  } catch {
    return `$${amount.toFixed(2)}`
  }
}

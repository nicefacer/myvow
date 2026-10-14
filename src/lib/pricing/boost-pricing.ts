/**
 * Boost prices (spec 6.4): the ONE table both boost rails read -- the Stripe
 * promotion_fee checkout and the wallet route. An admin prices each
 * (content type, placement) pair at /admin/boost-pricing.
 *
 * This replaces PROMOTION_FEE_TIERS, the hardcoded $25 / 7 days and
 * $75 / 30 days schedule whose own header flagged it as a placeholder awaiting
 * "BoostPricing-style admin config". A boost is now refused when no ACTIVE
 * price exists for the requested pair, so nothing can be bought at a price no
 * admin set.
 *
 * The boost fee is NOT the selling commission (PlatformFeeSetting): it buys a
 * position on MyVow's pages, charged up front, once per boost period.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { BoostPlacement } from '@prisma/client'
import { prisma } from '@/lib/prisma'

export const BOOST_PLACEMENTS = ['DIRECTORY_TOP', 'CATEGORY_TOP', 'SEARCH_RESULTS_TOP', 'HOMEPAGE_FEATURED'] as const satisfies readonly BoostPlacement[]

export const PLACEMENT_LABEL: Record<BoostPlacement, string> = {
  DIRECTORY_TOP: 'Top of the directory',
  CATEGORY_TOP: 'Top of its category',
  SEARCH_RESULTS_TOP: 'Top of search results',
  HOMEPAGE_FEATURED: 'Featured on the homepage',
}

/**
 * Content an admin can price. The promotion rail (Stripe) boosts EVENT,
 * PROGRAM, GROUP and COACH_PROFILE; the wallet rail boosts BLOG_POST, EVENT,
 * PRODUCT and PROGRAM.
 */
export const BOOSTABLE_TYPES = ['COACH_PROFILE', 'EVENT', 'PROGRAM', 'GROUP', 'BLOG_POST', 'PRODUCT'] as const
export type BoostableType = (typeof BOOSTABLE_TYPES)[number]

export const BOOSTABLE_LABEL: Record<BoostableType, string> = {
  COACH_PROFILE: 'Coach storefronts',
  EVENT: 'Events',
  PROGRAM: 'Programs',
  GROUP: 'Community groups',
  BLOG_POST: 'Blog posts',
  PRODUCT: 'Shop items',
}

export function isBoostPlacement(value: unknown): value is BoostPlacement {
  return typeof value === 'string' && (BOOST_PLACEMENTS as readonly string[]).includes(value)
}

export function isBoostableType(value: unknown): value is BoostableType {
  return typeof value === 'string' && (BOOSTABLE_TYPES as readonly string[]).includes(value)
}

export type BoostPrice = { entityType: string; placement: BoostPlacement; priceCents: number; durationDays: number }

/** The active price for one pair, or null -- the caller refuses the boost. */
export async function activeBoostPrice(entityType: string, placement: BoostPlacement): Promise<BoostPrice | null> {
  const row = await prisma.boostPricing.findUnique({
    where: { entityType_placement: { entityType, placement } },
    select: { entityType: true, placement: true, priceCents: true, durationDays: true, isActive: true },
  })
  if (!row || !row.isActive || row.priceCents <= 0 || row.durationDays <= 0) return null
  return { entityType: row.entityType, placement: row.placement, priceCents: row.priceCents, durationDays: row.durationDays }
}

/** Every active placement offered for one content type, cheapest first. */
export async function boostOptionsFor(entityType: string): Promise<BoostPrice[]> {
  const rows = await prisma.boostPricing.findMany({
    where: { entityType, isActive: true, priceCents: { gt: 0 }, durationDays: { gt: 0 } },
    orderBy: { priceCents: 'asc' },
    select: { entityType: true, placement: true, priceCents: true, durationDays: true },
  })
  return rows
}

/**
 * The legacy tiers, for exactly one purpose: a checkout session created before
 * BoostPricing priced placements carries `feeTier` in its metadata, and its
 * webhook must still grant what was paid for. Never used to price anything new.
 */
export const LEGACY_TIER_DAYS: Record<string, number> = { STANDARD: 7, FEATURED: 30 }

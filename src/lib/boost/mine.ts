/**
 * The signed-in member's own boostable content, with whatever boost is live
 * on each row.
 *
 * The boost store asks "what of mine can I boost?" rather than taking an
 * entity id from the page, so a member is only ever offered their own rows
 * and never has to know an id. That is a usability choice, not the security
 * boundary -- lib/boost/ownership.ts is, and api/boost/payment enforces it
 * independently of whatever this returned.
 *
 * PROGRAM is absent on purpose: a Program is an NGO programme with a budget
 * and beneficiaries and has no member owner, so it is never a member's to
 * boost. Admins and staff boost those from the admin side.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import type { WalletBoostType } from '@/lib/boost/ownership'

/** The per-member boostable types, cheapest path first in the UI. */
export const MINE_TYPES = ['EVENT', 'PRODUCT', 'BLOG_POST'] as const
export type MineType = (typeof MINE_TYPES)[number]

export const MINE_TYPE_LABEL: Record<MineType, string> = {
  EVENT: 'Events',
  PRODUCT: 'Products',
  BLOG_POST: 'Posts',
}

export interface BoostableRow {
  entityType: MineType
  entityId: string
  title: string
  /** ISO, or null when nothing is live. */
  boostedUntil: string | null
}

/** Live means strictly in the future: a boost that ended is not a boost. */
export function isBoostLive(boostedUntil: Date | string | null | undefined, now: Date = new Date()): boolean {
  if (!boostedUntil) return false
  const until = boostedUntil instanceof Date ? boostedUntil : new Date(boostedUntil)
  if (Number.isNaN(until.getTime())) return false
  return until.getTime() > now.getTime()
}

/** Newest first, and a live boost sorts above an expired or absent one. */
export function sortForStore(rows: BoostableRow[], now: Date = new Date()): BoostableRow[] {
  return [...rows].sort((a, b) => {
    const liveA = isBoostLive(a.boostedUntil, now)
    const liveB = isBoostLive(b.boostedUntil, now)
    if (liveA !== liveB) return liveA ? -1 : 1
    return a.title.localeCompare(b.title)
  })
}

const TAKE = 50

/**
 * Every row of the member's own content that a boost could apply to.
 *
 * Capped per type: the store is a picker, not an archive, and a member with
 * hundreds of posts does not need all of them in one response.
 */
export async function listMyBoostable(userId: string): Promise<BoostableRow[]> {
  const [events, products, posts] = await Promise.all([
    prisma.event.findMany({
      where: { submittedByUserId: userId },
      orderBy: { createdAt: 'desc' },
      take: TAKE,
      select: { id: true, title: true, boostedUntil: true },
    }),
    prisma.product.findMany({
      where: { sellerUserId: userId },
      orderBy: { createdAt: 'desc' },
      take: TAKE,
      select: { id: true, name: true, boostedUntil: true },
    }),
    prisma.blogPost.findMany({
      where: { authorId: userId },
      orderBy: { createdAt: 'desc' },
      take: TAKE,
      select: { id: true, title: true, boostedUntil: true },
    }),
  ])

  const rows: BoostableRow[] = [
    ...events.map((e) => ({
      entityType: 'EVENT' as const,
      entityId: e.id,
      title: e.title,
      boostedUntil: e.boostedUntil?.toISOString() ?? null,
    })),
    ...products.map((p) => ({
      entityType: 'PRODUCT' as const,
      entityId: p.id,
      title: p.name,
      boostedUntil: p.boostedUntil?.toISOString() ?? null,
    })),
    ...posts.map((b) => ({
      entityType: 'BLOG_POST' as const,
      entityId: b.id,
      title: b.title,
      boostedUntil: b.boostedUntil?.toISOString() ?? null,
    })),
  ]
  return sortForStore(rows)
}

/** MINE_TYPES is a subset of the wallet-payable types, which this pins. */
export const MINE_IS_WALLET_PAYABLE: Record<MineType, WalletBoostType> = {
  EVENT: 'EVENT',
  PRODUCT: 'PRODUCT',
  BLOG_POST: 'BLOG_POST',
}

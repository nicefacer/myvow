/**
 * Who may boost a piece of content.
 *
 * api/boost/payment charges the caller's wallet and sets boostedUntil on the
 * entity. Until this module existed it looked the entity up by id alone, so
 * any signed-in member with a wallet balance could boost content they do not
 * own -- including, because the NGO's own rows have no member owner, an
 * events row with submittedByUserId NULL or any Program at all. A member
 * could put the organisation's programme on HOMEPAGE_FEATURED.
 *
 * Ownership differs per type, and two of the four have a null case that means
 * "this is MyVow's, not a member's":
 *
 *   BLOG_POST  authorId           always set
 *   PRODUCT    sellerUserId       NULL = MyVow's own listing
 *   EVENT      submittedByUserId  NULL = NGO-created, not submitted by a member
 *   PROGRAM    (none)             an NGO programme: budget, beneficiaries, staff
 *
 * So a null owner is never a match, and PROGRAM is never a member's to boost.
 * Admins and staff may boost anything, which is how MyVow's own content and
 * programmes get boosted at all.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { Role } from '@prisma/client'
import { prisma } from '@/lib/prisma'

/** The types api/boost/payment can charge a wallet for. */
export const WALLET_BOOST_TYPES = ['BLOG_POST', 'EVENT', 'PRODUCT', 'PROGRAM'] as const
export type WalletBoostType = (typeof WALLET_BOOST_TYPES)[number]

export function isWalletBoostType(value: unknown): value is WalletBoostType {
  return typeof value === 'string' && (WALLET_BOOST_TYPES as readonly string[]).includes(value)
}

/** Roles that may boost content belonging to MyVow rather than to a member. */
const PLATFORM_ROLES: readonly Role[] = ['ADMIN', 'SUPER_ADMIN', 'STAFF'] as readonly Role[]

export function isPlatformRole(role: Role): boolean {
  return PLATFORM_ROLES.includes(role)
}

/**
 * The owning userId of a boostable row, or null when it has none -- either
 * because the column is null (MyVow's own) or because the type has no owner
 * column at all (PROGRAM). Returns undefined when the row does not exist, so
 * a caller can tell "not found" from "found, owned by nobody".
 */
export async function boostOwnerId(
  entityType: WalletBoostType,
  entityId: string
): Promise<string | null | undefined> {
  switch (entityType) {
    case 'BLOG_POST': {
      const row = await prisma.blogPost.findUnique({ where: { id: entityId }, select: { authorId: true } })
      return row ? row.authorId : undefined
    }
    case 'PRODUCT': {
      const row = await prisma.product.findUnique({ where: { id: entityId }, select: { sellerUserId: true } })
      return row ? row.sellerUserId : undefined
    }
    case 'EVENT': {
      const row = await prisma.event.findUnique({ where: { id: entityId }, select: { submittedByUserId: true } })
      return row ? row.submittedByUserId : undefined
    }
    case 'PROGRAM': {
      // No owner column: an NGO programme is never a member's to boost.
      const row = await prisma.program.findUnique({ where: { id: entityId }, select: { id: true } })
      return row ? null : undefined
    }
  }
}

export type BoostPermission = 'allowed' | 'not-found' | 'not-yours'

/**
 * Fail closed, and fail the same way for "someone else's" as for "does not
 * exist": the caller gets not-found for both, so a boost endpoint cannot be
 * used to confirm that an id exists. The same reason the shop answers 404
 * rather than 403 for another seller's product.
 */
export async function canBoost(
  viewer: { userId: string; role: Role },
  entityType: WalletBoostType,
  entityId: string
): Promise<BoostPermission> {
  const owner = await boostOwnerId(entityType, entityId)
  if (owner === undefined) return 'not-found'
  if (isPlatformRole(viewer.role)) return 'allowed'
  if (owner === null) return 'not-found'
  return owner === viewer.userId ? 'allowed' : 'not-found'
}

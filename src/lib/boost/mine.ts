/**
 * What this person owns that can be boosted.
 *
 * The brief: boosting is reachable from every user's settings page. That needs
 * two things -- the catalogue of what a boost costs, which admins set, and the
 * list of this person's own things that could carry one. Without the second,
 * a boost store is a price list with nothing to buy.
 *
 * Ownership here is the SAME predicate the payment route enforces, read from
 * the same columns. If the two disagreed, the store would offer something the
 * route then refused with a 404, which reads as a broken button.
 *
 * Only PUBLISHED things are offered. Boosting is placement within a directory,
 * so boosting a draft would be paying to move something nobody can see --
 * and offering it would imply that paying publishes it, which it does not.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import { BOOST_TYPES, type BoostEntityType } from '@/lib/boost/catalogue'

export interface BoostableEntity {
  entityType: BoostEntityType
  entityId: string
  title: string
  /** When a boost is already running on it, so the store can say so. */
  boostedUntil: string | null
}

function live(until: Date | null): boolean {
  return until !== null && until.getTime() > Date.now()
}

function row(
  entityType: BoostEntityType,
  entityId: string,
  title: string,
  boostedUntil: Date | null
): BoostableEntity {
  return {
    entityType,
    entityId,
    title: title?.trim() || 'Untitled',
    boostedUntil: live(boostedUntil) ? boostedUntil!.toISOString() : null,
  }
}

const PER_TYPE_LIMIT = 25

/**
 * Everything this person could boost, grouped by type.
 *
 * Each query is independent and the whole thing is best-effort per type: a
 * member with no coach profile should not see an error, just fewer options.
 */
export async function listBoostableEntities(userId: string): Promise<BoostableEntity[]> {
  const [profile, posts, events, programs, products, groups, services] = await Promise.all([
    prisma.coachProfile
      .findUnique({
        where: { userId },
        select: { id: true, displayName: true, isPublished: true, boostedUntil: true },
      })
      .catch(() => null),
    prisma.blogPost
      .findMany({
        where: { authorId: userId, status: 'PUBLISHED' },
        orderBy: { createdAt: 'desc' },
        take: PER_TYPE_LIMIT,
        select: { id: true, title: true, boostedUntil: true },
      })
      .catch(() => []),
    prisma.event
      .findMany({
        where: { submittedByUserId: userId, status: 'PUBLISHED' },
        orderBy: { startDate: 'desc' },
        take: PER_TYPE_LIMIT,
        select: { id: true, title: true, boostedUntil: true },
      })
      .catch(() => []),
    prisma.programListing
      .findMany({
        where: { submittedByUserId: userId, status: 'PUBLISHED' },
        orderBy: { createdAt: 'desc' },
        take: PER_TYPE_LIMIT,
        select: { id: true, title: true, boostedUntil: true },
      })
      .catch(() => []),
    prisma.product
      .findMany({
        where: { sellerUserId: userId, status: 'PUBLISHED' },
        orderBy: { createdAt: 'desc' },
        take: PER_TYPE_LIMIT,
        select: { id: true, name: true, boostedUntil: true },
      })
      .catch(() => []),
    prisma.group
      .findMany({
        // isListed, not merely created: an unlisted group is not in the
        // directory a boost moves things within.
        where: { createdByUserId: userId, isListed: true },
        orderBy: { createdAt: 'desc' },
        take: PER_TYPE_LIMIT,
        select: { id: true, name: true, boostedUntil: true },
      })
      .catch(() => []),
    prisma.coachService
      .findMany({
        where: { profile: { userId }, isListed: true },
        orderBy: { sortOrder: 'asc' },
        take: PER_TYPE_LIMIT,
        select: { id: true, title: true, boostedUntil: true },
      })
      .catch(() => []),
  ])

  const entities: BoostableEntity[] = []

  // A storefront nobody can reach is not worth promoting, so an unpublished
  // profile is not offered.
  if (profile?.isPublished) {
    entities.push(row('COACH_PROFILE', profile.id, profile.displayName, profile.boostedUntil))
  }
  for (const post of posts) entities.push(row('BLOG_POST', post.id, post.title, post.boostedUntil))
  for (const event of events) entities.push(row('EVENT', event.id, event.title, event.boostedUntil))
  for (const program of programs) {
    entities.push(row('PROGRAM', program.id, program.title, program.boostedUntil))
  }
  for (const product of products) {
    entities.push(row('PRODUCT', product.id, product.name, product.boostedUntil))
  }
  for (const group of groups) entities.push(row('GROUP', group.id, group.name, group.boostedUntil))
  for (const service of services) {
    entities.push(row('COACH_SERVICE', service.id, service.title, service.boostedUntil))
  }

  return entities
}

/** Groups the flat list for rendering, in catalogue order. */
export function groupByType(
  entities: BoostableEntity[]
): { entityType: BoostEntityType; label: string; placement: string; items: BoostableEntity[] }[] {
  const byType = new Map<BoostEntityType, BoostableEntity[]>()
  for (const entity of entities) {
    const bucket = byType.get(entity.entityType) ?? []
    bucket.push(entity)
    byType.set(entity.entityType, bucket)
  }
  return [...byType.entries()].map(([entityType, items]) => ({
    entityType,
    label: BOOST_TYPES[entityType].label,
    placement: BOOST_TYPES[entityType].placement,
    items,
  }))
}

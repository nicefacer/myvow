/**
 * Public read models for coach storefront products.
 *
 * These loaders return ONLY published products, with the children the public
 * page renders. A DRAFT or PRIVATE product is invisible here — there is no code
 * path that lets an unpublished product reach a visitor. Reviews are limited to
 * those not REJECTED, matching the rating aggregate.
 */

import { prisma } from '@/lib/prisma'

const PUBLIC_INCLUDE = {
  packages: { orderBy: { sortOrder: 'asc' } },
  benefits: { orderBy: { sortOrder: 'asc' } },
  extras: { orderBy: { sortOrder: 'asc' } },
  faqs: { orderBy: { sortOrder: 'asc' } },
  media: { orderBy: { sortOrder: 'asc' }, include: { mediaObject: true } },
  reviews: {
    where: { moderationStatus: { not: 'REJECTED' } },
    orderBy: { createdAt: 'desc' },
    include: {
      user: { select: { firstName: true, lastName: true } },
    },
  },
} as const

/** Published products for a profile id, in display order — for the store page section. */
export async function getPublishedProductsForProfileId(profileId: string) {
  return prisma.coachProduct.findMany({
    where: { profileId, visibility: 'PUBLISHED' },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
    include: {
      packages: { orderBy: { sortOrder: 'asc' } },
      media: { orderBy: { sortOrder: 'asc' }, include: { mediaObject: true }, take: 1 },
    },
  })
}

/**
 * One published product by the coach handle and product slug, with everything
 * the product page shows. Returns null when the coach is unpublished, the slug
 * is unknown, or the product itself is not published.
 */
export async function getPublishedProductByHandleSlug(handle: string, slug: string) {
  const profile = await prisma.coachProfile.findFirst({
    where: { handle, isPublished: true },
    select: {
      id: true,
      // So the product page can tell the coach viewing her own product from a
      // visitor; never rendered.
      userId: true,
      handle: true,
      displayName: true,
      title: true,
      avatar: true,
      about: true,
      location: true,
      languages: true,
      ratingAverage: true,
      ratingCount: true,
      // Real verification state drives the trust row — never a hardcoded badge.
      counselor: { select: { isApproved: true, approvedAt: true } },
    },
  })
  if (!profile) return null

  const product = await prisma.coachProduct.findFirst({
    where: { profileId: profile.id, slug, visibility: 'PUBLISHED' },
    include: PUBLIC_INCLUDE,
  })
  if (!product) return null

  return { profile, product }
}

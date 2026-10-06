import type { PrismaClient } from '@prisma/client'

/**
 * Stable lookup key (Badge.slug) of the leader reward granted when a prayer
 * circle reaches 100 members. Callers look the badge up by this slug.
 *
 * Like seed-rooms.ts this file has no '@/...' imports so prisma/seed.ts (plain
 * ts-node, no path aliases) can import it relatively.
 */
export const CIRCLE_100_BADGE_SLUG = 'circle-100'

/**
 * Idempotently ensure the "100 Circle" badge exists. Upserts on the unique
 * slug; `update: {}` is a deliberate no-op so re-running (or an admin editing
 * the copy later) is never clobbered.
 */
export async function seedCircle100Badge(prisma: PrismaClient) {
  return prisma.badge.upsert({
    where: { slug: CIRCLE_100_BADGE_SLUG },
    update: {},
    create: {
      slug: CIRCLE_100_BADGE_SLUG,
      name: '100 Circle',
      description: 'Led a prayer circle to 100 members.',
      icon: 'users',
      xpValue: 0,
    },
  })
}

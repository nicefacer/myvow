import type { PrismaClient } from '@prisma/client'

/**
 * The 4 rooms every Covenant Community deployment ships with, keyed by a
 * stable slug (not name). Seeding by slug -- rather than upserting on name,
 * or blindly creating -- means running the seed again (local dev, CI, a
 * redeploy) always converges on exactly these 4 rows instead of duplicating
 * them, and an admin who later renames a room from /admin/community-rooms is
 * never clobbered back by a re-seed: `update: {}` below is a deliberate
 * no-op once the slug already exists.
 *
 * This file intentionally has no import on '@/lib/prisma' (only the
 * @prisma/client *type*, erased at compile time) so prisma/seed.ts -- run
 * through plain ts-node with no path-alias registration -- can pull it in
 * with a relative import without needing '@/...' resolution at runtime.
 */
export const DEFAULT_COMMUNITY_ROOMS: ReadonlyArray<{ slug: string; name: string; description: string }> = [
  {
    slug: 'default-healing-from-divorce',
    name: 'Healing from Divorce',
    description: 'A safe space to process grief, loss, and the road forward after divorce.',
  },
  {
    slug: 'default-healing-from-a-strange-woman',
    name: 'Healing From a Strange Woman',
    description: 'Support and guidance for the wounds left by infidelity and outside entanglements.',
  },
  {
    slug: 'default-my-husband-is-cheating',
    name: 'My Husband Is Cheating',
    description: 'A place to be honest about suspected or confirmed betrayal and find covenant counsel.',
  },
  {
    slug: 'default-there-shall-be-none-barren',
    name: 'There Shall Be None Barren',
    description: 'Encouragement and prayer for those walking the path of infertility and waiting on the promise.',
  },
]

/** Any client with the covenantCommunityRoom delegate -- the app's shared
 *  singleton (@/lib/prisma) or a seed script's own `new PrismaClient()`. */
type RoomsClient = Pick<PrismaClient, 'covenantCommunityRoom'>

/** Idempotent: safe to call on every seed run. */
export async function seedDefaultCommunityRooms(client: RoomsClient): Promise<void> {
  for (let i = 0; i < DEFAULT_COMMUNITY_ROOMS.length; i++) {
    const room = DEFAULT_COMMUNITY_ROOMS[i]
    await client.covenantCommunityRoom.upsert({
      where: { slug: room.slug },
      update: {},
      create: { slug: room.slug, name: room.name, description: room.description, position: i },
    })
  }
}

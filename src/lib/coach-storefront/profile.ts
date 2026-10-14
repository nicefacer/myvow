/**
 * Creating a coach's storefront.
 *
 * Until this existed, `coachProfile.create` appeared nowhere in src/: the only
 * code that made one was a backfill REHEARSAL script. So no coach could obtain
 * a storefront, which meant the "New product" button in My Services was
 * unreachable by construction and the marketplace fell back to SAMPLE_COACHES
 * for every visitor.
 *
 * A profile is created UNPUBLISHED. An empty storefront on the public
 * marketplace is worse than no storefront: the coach publishes it herself once
 * it says something.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import { slugify, uniqueSlug } from '@/lib/coach-products/slug'

export interface EnsuredProfile {
  id: string
  handle: string
  /** False when a profile already existed, so callers can skip a welcome notice. */
  created: boolean
}

/**
 * The caller's storefront, creating a DRAFT one if they have none.
 *
 * Idempotent: `userId` is `@unique` on CoachProfile, so an admin re-approving
 * an application -- or any redelivered call -- must return the existing row
 * rather than throwing a unique-constraint error and 500ing the approval.
 */
export async function ensureProfileForUser(
  userId: string,
  nameHint: string
): Promise<EnsuredProfile> {
  const existing = await prisma.coachProfile.findUnique({
    where: { userId },
    select: { id: true, handle: true },
  })
  if (existing) return { ...existing, created: false }

  // Callers fall back to the account email for a coach with no name. An email
  // may seed the handle (local part only) but must never become the display
  // name: she can publish the storefront unedited, and a published email is a
  // disclosure of sealed PII.
  const isEmail = nameHint.includes('@')
  const handleSource = isEmail ? nameHint.split('@')[0] : nameHint

  // slugify() falls back to "product" for a name that reduces to nothing,
  // which would read oddly as a coach URL.
  const base = slugify(handleSource)
  const handleBase = base === 'product' ? 'coach' : base

  // The handle is unique platform-wide, not per profile, so the collision set
  // is every other coach's handle that shares this stem.
  const neighbours = await prisma.coachProfile.findMany({
    where: { handle: { startsWith: handleBase } },
    select: { handle: true },
  })
  const handle = uniqueSlug(handleBase, neighbours.map((p) => p.handle))

  const created = await prisma.coachProfile.create({
    data: {
      userId,
      handle,
      displayName: isEmail ? 'MyVow coach' : nameHint.trim() || 'MyVow coach',
      title: '',
      about: '',
      isPublished: false,
    },
    select: { id: true, handle: true },
  })
  return { ...created, created: true }
}

/**
 * HTTP plumbing for the storefront routes, mirroring
 * src/lib/coach-credentials/http.ts: reuse the course-builder actor,
 * rate-limit and parse helpers, and resolve the caller's own profile.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { HttpError, requireActor } from '@/lib/course-builder/http'
import { prisma } from '@/lib/prisma'

export { handle, HttpError, requireActor, limitWrites, parseBody } from '@/lib/course-builder/http'

export async function requireOwnerProfile(): Promise<{ userId: string; profileId: string }> {
  const actor = await requireActor()
  const profile = await prisma.coachProfile.findUnique({
    where: { userId: actor.userId },
    select: { id: true },
  })
  // Every approved coach now has one (src/lib/coach-storefront/profile.ts), so
  // this fires only for the STAFF/ADMIN roles the middleware also admits.
  if (!profile) throw new HttpError(403, 'You do not have a coach storefront yet.')
  return { userId: actor.userId, profileId: profile.id }
}

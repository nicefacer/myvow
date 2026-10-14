/**
 * One-off: give every already-approved coach a DRAFT storefront.
 *
 * Coaches approved before src/lib/coach-storefront/profile.ts existed have
 * role COACH and no CoachProfile, so their dashboards are dead ends. Safe to
 * re-run: ensureProfileForUser is idempotent.
 *
 *   npm run coaches:backfill-profiles
 *
 * The npm script preloads ./load-env (env file + the `@/` alias) with `-r`,
 * rather than importing it here, because an import would mutate process.env
 * inside the jest suite that exercises this function.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '../src/lib/prisma'
import { ensureProfileForUser } from '../src/lib/coach-storefront/profile'

export async function backfillCoachProfiles(): Promise<{ scanned: number; created: number }> {
  const coaches = await prisma.user.findMany({
    where: { role: 'COACH', coachProfile: { is: null } },
    select: { id: true, firstName: true, lastName: true, email: true },
  })

  let created = 0
  for (const coach of coaches) {
    const name = [coach.firstName, coach.lastName].filter(Boolean).join(' ') || coach.email
    const result = await ensureProfileForUser(coach.id, name)
    if (result.created) created += 1
  }
  return { scanned: coaches.length, created }
}

if (require.main === module) {
  backfillCoachProfiles()
    .then((r) => {
      console.log(`[backfill-coach-profiles] scanned ${r.scanned}, created ${r.created}`)
      return prisma.$disconnect()
    })
    .catch(async (err) => {
      console.error('[backfill-coach-profiles] failed', err)
      await prisma.$disconnect()
      process.exit(1)
    })
}

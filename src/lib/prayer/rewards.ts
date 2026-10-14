import { prisma } from '@/lib/prisma'
import type { Role } from '@prisma/client'
import { notifyMany } from '@/lib/notifications/notify'
import { CIRCLE_100_BADGE_SLUG } from '@/lib/prayer/seed-badge'

export const CIRCLE_MEMBER_CAP = 100
const ADMIN_ROLES: Role[] = ['ADMIN', 'SUPER_ADMIN']

/**
 * When a prayer circle reaches 100 members, award its leader the "100 Circle"
 * badge and tell the admins. Idempotent on [userId, badgeId] (the admins are
 * only told the first time). Best-effort: it never throws, so a reward problem
 * can never fail the join that triggered it.
 */
export async function awardCircleLeaderBadge(circleId: string): Promise<void> {
  try {
    const circle = await prisma.prayerCircle.findUnique({
      where: { id: circleId },
      select: { id: true, name: true, leaderUserId: true },
    })
    if (!circle?.leaderUserId) return

    const members = await prisma.prayerCircleMembership.count({ where: { circleId } })
    if (members < CIRCLE_MEMBER_CAP) return

    const badge = await prisma.badge.findUnique({ where: { slug: CIRCLE_100_BADGE_SLUG } })
    if (!badge) {
      console.warn(`[prayer] "${CIRCLE_100_BADGE_SLUG}" badge row is missing; run seedCircle100Badge`)
      return
    }

    const key = { userId_badgeId: { userId: circle.leaderUserId, badgeId: badge.id } }
    const already = await prisma.userBadge.findUnique({ where: key })
    if (already) return
    // upsert (not create) so a concurrent award is a no-op rather than a P2002.
    await prisma.userBadge.upsert({
      where: key,
      update: {},
      create: { userId: circle.leaderUserId, badgeId: badge.id },
    })

    const admins = await prisma.user.findMany({
      where: { role: { in: ADMIN_ROLES } },
      select: { id: true },
    })
    await notifyMany(
      admins.map((a) => a.id),
      {
        category: 'announcements',
        title: '100 Circle reached',
        message: `The prayer circle "${circle.name}" reached ${CIRCLE_MEMBER_CAP} members and its leader earned the 100 Circle badge.`,
        link: '/prayer-circles',
      }
    )
  } catch (err) {
    console.warn('[prayer] awardCircleLeaderBadge failed', err instanceof Error ? err.message : 'unknown')
  }
}

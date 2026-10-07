/**
 * "My coaches": the marketplace coaches a client has genuinely engaged.
 *
 * A client has a coach when ANY of these exist (read-only; no new model):
 *   1. a PAID booking -- EscrowTransaction (subject = the client's subjectId,
 *      status HELD/DISPUTED/RELEASED/PARTIALLY_REFUNDED) whose counselor maps to
 *      the coach profile (CoachProfile.counselorId) or whose CoachService
 *      belongs to it; or an ACTIVE/FULLY_DRAWN PackagePurchase;
 *   2. a CounselingSession (ACTIVE or CLOSED) with that coach's counselor;
 *   3. an ACTIVE CoachCourseEnrollment in a course the coach owns
 *      (CoachCourse.ownerUserId = CoachProfile.userId).
 *
 * Only the coach's PUBLIC listing identity (handle/displayName/avatar from
 * CoachProfile) is returned -- never the client's data.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'

export type CoachRef = {
  coachProfileId: string
  handle: string
  displayName: string
  avatar?: string | null
}

const PAID_ESCROW = ['HELD', 'DISPUTED', 'RELEASED', 'PARTIALLY_REFUNDED'] as const
const PAID_PACKAGE = ['ACTIVE', 'FULLY_DRAWN'] as const
const ENGAGED_SESSION = ['ACTIVE', 'CLOSED'] as const

const SELECT = { id: true, handle: true, displayName: true, avatar: true } as const

/** Builds the "this client engaged this coach" filter for a client. */
function engagedWhere(userId: string, subjectId: string): Prisma.CoachProfileWhereInput {
  return {
    OR: [
      // 1. Paid booking (via the coach's counselor registry row, or the service).
      {
        counselor: {
          escrows: { some: { subjectId, status: { in: [...PAID_ESCROW] } } },
        },
      },
      { services: { some: { escrows: { some: { subjectId, status: { in: [...PAID_ESCROW] } } } } } },
      {
        counselor: {
          packagePurchases: { some: { subjectId, status: { in: [...PAID_PACKAGE] } } },
        },
      },
      // 2. Counseling session with the coach's counselor.
      {
        counselor: {
          sessions: { some: { subjectId, status: { in: [...ENGAGED_SESSION] } } },
        },
      },
      // 3. Active enrolment in a course the coach owns.
      {
        user: {
          coachCoursesOwned: {
            some: { enrollments: { some: { userId, status: 'ACTIVE' } } },
          },
        },
      },
    ],
  }
}

export async function myCoaches(userId: string): Promise<CoachRef[]> {
  const me = await prisma.user.findUnique({ where: { id: userId }, select: { subjectId: true } })
  if (!me) return []
  const rows = await prisma.coachProfile.findMany({
    where: engagedWhere(userId, me.subjectId),
    select: SELECT,
    orderBy: { displayName: 'asc' },
  })
  // A single findMany over an OR already de-duplicates by profile.
  return rows.map((r) => ({
    coachProfileId: r.id,
    handle: r.handle,
    displayName: r.displayName,
    avatar: r.avatar,
  }))
}

/**
 * Resolves the coach (by public handle or profile id) only if the client has a
 * qualifying engagement with them. Fails closed with a 404 so a coach id or
 * handle cannot be probed.
 */
export async function assertHasCoach(userId: string, handleOrId: string): Promise<CoachRef> {
  const found = (await myCoaches(userId)).find(
    (c) => c.handle === handleOrId || c.coachProfileId === handleOrId
  )
  if (!found) {
    const err = new Error('Coach not found.') as Error & { status?: number }
    err.status = 404
    throw err
  }
  return found
}

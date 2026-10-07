/**
 * "Coach clients": the inverse of myCoaches (src/lib/coach/my-coaches.ts).
 *
 * Given a coach's user id, the client users who have a qualifying PAID
 * engagement with THAT coach -- the same paths myCoaches resolves from the
 * client side, read from the coach side:
 *   1. a paid booking -- EscrowTransaction (HELD/DISPUTED/RELEASED/
 *      PARTIALLY_REFUNDED) whose counselor is the coach's CoachProfile.counselor
 *      or whose CoachService belongs to the coach's profile; or an
 *      ACTIVE/FULLY_DRAWN PackagePurchase with the coach's counselor;
 *   2. a CounselingSession (ACTIVE or CLOSED) with the coach's counselor;
 *   3. an ACTIVE CoachCourseEnrollment in a course the coach owns.
 *
 * Escrow/package/session rows key on the pseudonymous User.subjectId (no FK), so
 * those paths yield subject ids that are resolved back to users here; the
 * enrolment path keys on User.id directly.
 *
 * Only the client's PUBLIC pen name (User.displayName) is returned -- never the
 * sealed real name or any other PHI. Clients are de-duplicated by user id.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'

export type ClientRef = { userId: string; displayName: string }

const PAID_ESCROW = ['HELD', 'DISPUTED', 'RELEASED', 'PARTIALLY_REFUNDED'] as const
const PAID_PACKAGE = ['ACTIVE', 'FULLY_DRAWN'] as const
const ENGAGED_SESSION = ['ACTIVE', 'CLOSED'] as const

/** Shown where a client has no public pen name set. */
const FALLBACK_NAME = 'Member'

export async function coachClients(coachUserId: string): Promise<ClientRef[]> {
  const profile = await prisma.coachProfile.findUnique({
    where: { userId: coachUserId },
    select: { id: true, counselorId: true },
  })
  if (!profile) return []

  // Paths 1 + 2: rows keyed on the client's subjectId.
  const byCounselor = profile.counselorId ? { counselorId: profile.counselorId } : null
  const [escrowsViaCounselor, escrowsViaService, packages, sessions] = await Promise.all([
    byCounselor
      ? prisma.escrowTransaction.findMany({
          where: { ...byCounselor, status: { in: [...PAID_ESCROW] } },
          select: { subjectId: true },
        })
      : [],
    prisma.escrowTransaction.findMany({
      where: { service: { profileId: profile.id }, status: { in: [...PAID_ESCROW] } },
      select: { subjectId: true },
    }),
    byCounselor
      ? prisma.packagePurchase.findMany({
          where: { ...byCounselor, status: { in: [...PAID_PACKAGE] } },
          select: { subjectId: true },
        })
      : [],
    byCounselor
      ? prisma.counselingSession.findMany({
          where: { ...byCounselor, status: { in: [...ENGAGED_SESSION] } },
          select: { subjectId: true },
        })
      : [],
  ])
  const subjectIds = [
    ...new Set(
      [...escrowsViaCounselor, ...escrowsViaService, ...packages, ...sessions].map((r) => r.subjectId)
    ),
  ]

  // Path 3 (keyed on User.id) is folded into the same user query, so a client
  // reached by several paths is a single row.
  const users = await prisma.user.findMany({
    where: {
      OR: [
        ...(subjectIds.length ? [{ subjectId: { in: subjectIds } }] : []),
        {
          coachCourseEnrollments: {
            some: { status: 'ACTIVE' as const, course: { ownerUserId: coachUserId } },
          },
        },
      ],
    },
    select: { id: true, displayName: true },
  })

  return users
    .filter((u) => u.id !== coachUserId)
    .map((u) => ({ userId: u.id, displayName: u.displayName?.trim() || FALLBACK_NAME }))
    .sort((a, b) => a.displayName.localeCompare(b.displayName))
}

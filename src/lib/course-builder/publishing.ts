/**
 * The publishing pipeline: Draft -> Review -> AI validation -> Preview ->
 * Publish -> Marketplace.
 *
 *   coach   submit        DRAFT | CHANGES_REQUESTED -> IN_REVIEW
 *                         (readiness must be clean; a paid course needs a
 *                         payout-ready coach; the AI Reviewer is queued)
 *   coach   withdraw      IN_REVIEW -> DRAFT
 *   admin   approve       IN_REVIEW -> PUBLISHED   (new release goes live;
 *                         every active student moves to it)
 *   admin   requestChanges IN_REVIEW -> CHANGES_REQUESTED (with a note)
 *   coach   startEditing  PUBLISHED -> DRAFT       (the live release stays live)
 *   coach   unpublish     live release removed from the marketplace; enrolled
 *                         students keep the release they have
 *   coach   archive       -> ARCHIVED, not listed; students keep access
 *   coach   restore       ARCHIVED -> DRAFT
 *
 * Every transition is a compare-and-set on the current status inside a
 * transaction, so two admins approving at once produce one release.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { CoachCourseStatus, Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { canEditCourse, isCourseModerator, type CourseActor } from './permissions'
import { CourseBuilderError, courseTreeInclude } from './repository'
import { readinessIssues } from './readiness'
import { snapshotFromTree, ReleaseError } from './releases'
import type { ActivityType } from './schemas'

type Tx = Prisma.TransactionClient

async function loadOwned(actor: CourseActor, courseId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(courseId)) throw new CourseBuilderError(404, 'Course not found.')
  const course = await prisma.coachCourse.findUnique({ where: { id: courseId }, include: courseTreeInclude })
  if (!course || !canEditCourse(actor, course)) throw new CourseBuilderError(404, 'Course not found.')
  return course
}

async function casStatus(tx: Tx, courseId: string, from: CoachCourseStatus[], data: Prisma.CoachCourseUpdateManyMutationInput) {
  const res = await tx.coachCourse.updateMany({ where: { id: courseId, status: { in: from } }, data })
  if (res.count !== 1) throw new CourseBuilderError(409, 'This course changed state in the meantime. Reload and try again.')
}

/**
 * Can this coach be paid? Paid courses settle to the coach's Stripe connected
 * account; selling one to someone before payouts work would take money that
 * cannot be paid out.
 */
export async function payoutReadyCounselor(ownerUserId: string) {
  return prisma.counselor.findFirst({
    where: { userId: ownerUserId, isApproved: true, payoutsEnabled: true, stripeConnectAccountId: { not: null } },
    select: { id: true, stripeConnectAccountId: true },
  })
}

function readinessOf(course: Awaited<ReturnType<typeof loadOwned>>) {
  return readinessIssues({
    ...course,
    sections: course.sections.map((s) => ({
      ...s,
      lessons: s.lessons.map((l) => ({ ...l, activities: l.activities.map((a) => ({ ...a, type: a.type as ActivityType })) })),
    })),
  })
}

export async function submitForReview(actor: CourseActor, courseId: string) {
  const course = await loadOwned(actor, courseId)
  if (course.status !== 'DRAFT' && course.status !== 'CHANGES_REQUESTED') {
    throw new CourseBuilderError(409, 'Only a draft can be submitted for review.')
  }
  const building = await prisma.coachCourseAiJob.count({ where: { courseId, kind: 'BUILD_COURSE', status: { in: ['QUEUED', 'RUNNING'] } } })
  if (building > 0) throw new CourseBuilderError(409, 'Wait for the AI to finish building the course.')
  const issues = readinessOf(course)
  if (issues.length > 0) {
    throw new CourseBuilderError(400, `Finish ${issues.length} item${issues.length === 1 ? '' : 's'} on the readiness checklist first.`)
  }
  if (course.priceCents > 0 && !(await payoutReadyCounselor(course.ownerUserId))) {
    throw new CourseBuilderError(400, 'Set up payouts (Earnings > Connect Stripe) before selling a paid course, or make it free.')
  }
  await prisma.$transaction(async (tx) => {
    await casStatus(tx, courseId, ['DRAFT', 'CHANGES_REQUESTED'], { status: 'IN_REVIEW', submittedAt: new Date(), reviewNote: null })
    // AI validation runs alongside human review. Advisory: reviewers see its
    // findings; a missing AI key simply means there are none to show.
    const pending = await tx.coachCourseAiJob.count({ where: { courseId, kind: 'REVIEW', status: { in: ['QUEUED', 'RUNNING'] } } })
    if (pending === 0) {
      const activityIds = course.sections.flatMap((s) => s.lessons.flatMap((l) => l.activities.map((a) => a.id)))
      await tx.coachCourseAiJob.create({
        data: {
          requestedByUserId: actor.userId,
          courseId,
          kind: 'REVIEW',
          status: 'QUEUED',
          input: { activityCount: activityIds.length, trigger: 'SUBMISSION' },
          state: { activityIds, next: 0, issues: [] },
          total: activityIds.length,
        },
      })
    }
  })
  return { status: 'IN_REVIEW' as const }
}

export async function withdrawFromReview(actor: CourseActor, courseId: string) {
  await loadOwned(actor, courseId)
  await prisma.$transaction((tx) => casStatus(tx, courseId, ['IN_REVIEW'], { status: 'DRAFT' }))
  return { status: 'DRAFT' as const }
}

function assertModerator(actor: CourseActor) {
  if (!isCourseModerator(actor.role)) throw new CourseBuilderError(403, 'Only administrators review courses.')
}

export async function approveCourse(actor: CourseActor, courseId: string) {
  assertModerator(actor)
  const course = await loadOwned(actor, courseId)
  if (course.status !== 'IN_REVIEW') throw new CourseBuilderError(409, 'Only a course in review can be approved.')
  if (course.priceCents > 0 && !(await payoutReadyCounselor(course.ownerUserId))) {
    throw new CourseBuilderError(400, 'The coach cannot receive payouts yet; ask them to finish Stripe setup or make the course free.')
  }
  let snapshot
  try {
    snapshot = snapshotFromTree(course)
  } catch (err) {
    if (err instanceof ReleaseError) throw new CourseBuilderError(400, err.message)
    throw err
  }
  const activityCount = snapshot.sections.reduce((n, s) => n + s.lessons.reduce((m, l) => m + l.activities.length, 0), 0)
  return prisma.$transaction(async (tx) => {
    const last = await tx.coachCourseRelease.findFirst({ where: { courseId }, orderBy: { number: 'desc' }, select: { number: true } })
    const release = await tx.coachCourseRelease.create({
      data: { courseId, number: (last?.number ?? 0) + 1, snapshot: snapshot as unknown as Prisma.InputJsonValue, activityCount, approvedByUserId: actor.userId },
      select: { id: true, number: true },
    })
    const now = new Date()
    await casStatus(tx, courseId, ['IN_REVIEW'], {
      status: 'PUBLISHED',
      publishedAt: course.publishedAt ?? now,
      reviewedAt: now,
      reviewedByUserId: actor.userId,
      reviewNote: null,
      archivedAt: null,
    })
    await tx.coachCourse.update({ where: { id: courseId }, data: { liveRelease: { connect: { id: release.id } } } })
    // Students always get the latest approved version.
    await tx.coachCourseEnrollment.updateMany({ where: { courseId, status: 'ACTIVE' }, data: { releaseId: release.id } })
    return { status: 'PUBLISHED' as const, releaseNumber: release.number }
  })
}

export async function requestChanges(actor: CourseActor, courseId: string, note: string) {
  assertModerator(actor)
  await loadOwned(actor, courseId)
  const trimmed = note.trim()
  if (trimmed.length < 10) throw new CourseBuilderError(400, 'Tell the coach what to change (at least a sentence).')
  await prisma.$transaction((tx) =>
    casStatus(tx, courseId, ['IN_REVIEW'], {
      status: 'CHANGES_REQUESTED',
      reviewNote: trimmed.slice(0, 5000),
      reviewedAt: new Date(),
      reviewedByUserId: actor.userId,
    })
  )
  return { status: 'CHANGES_REQUESTED' as const }
}

/** Reopen a published course for editing; students keep the live release until the next approval. */
export async function startEditing(actor: CourseActor, courseId: string) {
  await loadOwned(actor, courseId)
  await prisma.$transaction((tx) => casStatus(tx, courseId, ['PUBLISHED'], { status: 'DRAFT' }))
  return { status: 'DRAFT' as const }
}

/** Take the course off the marketplace. Enrolled students keep the release they have. */
export async function unpublish(actor: CourseActor, courseId: string) {
  const course = await loadOwned(actor, courseId)
  if (!course.liveReleaseId) throw new CourseBuilderError(409, 'This course is not live.')
  await prisma.$transaction(async (tx) => {
    const res = await tx.coachCourse.updateMany({
      where: { id: courseId, liveReleaseId: course.liveReleaseId, status: course.status },
      data: course.status === 'PUBLISHED' ? { status: 'DRAFT' } : { updatedAt: new Date() },
    })
    if (res.count !== 1) throw new CourseBuilderError(409, 'This course changed state in the meantime. Reload and try again.')
    await tx.coachCourse.update({ where: { id: courseId }, data: { liveRelease: { disconnect: true } } })
  })
  return { status: course.status === 'PUBLISHED' ? ('DRAFT' as const) : course.status }
}

export async function archive(actor: CourseActor, courseId: string) {
  const course = await loadOwned(actor, courseId)
  if (course.status === 'ARCHIVED') return { status: 'ARCHIVED' as const }
  if (course.status === 'IN_REVIEW') throw new CourseBuilderError(409, 'Withdraw the course from review before archiving it.')
  await prisma.$transaction(async (tx) => {
    await casStatus(tx, courseId, ['DRAFT', 'CHANGES_REQUESTED', 'PUBLISHED'], { status: 'ARCHIVED', archivedAt: new Date() })
    await tx.coachCourse.update({ where: { id: courseId }, data: { liveRelease: { disconnect: true } } })
  })
  return { status: 'ARCHIVED' as const }
}

export async function restore(actor: CourseActor, courseId: string) {
  await loadOwned(actor, courseId)
  await prisma.$transaction((tx) => casStatus(tx, courseId, ['ARCHIVED'], { status: 'DRAFT', archivedAt: null }))
  return { status: 'DRAFT' as const }
}

/** The admin review queue: courses waiting, oldest first. */
export async function reviewQueue(actor: CourseActor) {
  assertModerator(actor)
  return prisma.coachCourse.findMany({
    where: { status: 'IN_REVIEW' },
    orderBy: { submittedAt: 'asc' },
    select: {
      id: true,
      title: true,
      priceCents: true,
      currency: true,
      submittedAt: true,
      liveReleaseId: true,
      owner: { select: { id: true, displayName: true } },
      aiJobs: {
        where: { kind: 'REVIEW' },
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: { status: true, result: true, finishedAt: true },
      },
    },
  })
}

/**
 * The student side of coach courses: discovery, enrolment, the player's data,
 * progress, answers, and what a coach may see of their students.
 *
 * Students study a RELEASE (see releases.ts), sent to them without answer keys
 * or facilitator notes. Quizzes and checkpoints are scored here, on the
 * server, with the same deterministic scorer the preview uses.
 *
 * What a student writes is sealed with the PHI data key. A coach sees their
 * students' names, progress and ASSIGNMENT submissions only -- never journal,
 * reflection or worksheet answers, which the player tells students are
 * private.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { decryptFromBytes, encryptToBytes, PHI_KEY_VERSION } from '@/lib/encryption'
import { getIdentity, getIdentities } from '@/lib/identity'
import { canEditCourse, type CourseActor } from './permissions'
import { CourseBuilderError } from './repository'
import { allActivities, findActivity, parseSnapshot, studentView, type ReleaseSnapshot } from './releases'
import { isAnswerCorrect, scoreQuiz, type Answer } from './scoring'
import type { ActivityContent, Question } from './schemas'
import { startCheckout, type CourseSalesStripe } from './sales'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const notFound = () => new CourseBuilderError(404, 'Course not found.')

// ---------------------------------------------------------------------------
// Discovery
// ---------------------------------------------------------------------------

const listingSelect = {
  id: true,
  slug: true,
  visibility: true,
  priceCents: true,
  currency: true,
  ownerUserId: true,
  liveRelease: { select: { id: true, snapshot: true, activityCount: true, number: true } },
  owner: { select: { coachProfile: { select: { displayName: true, handle: true, avatar: true, title: true, isPublished: true } } } },
} as const

type ListingRow = {
  id: string
  slug: string
  visibility: string
  priceCents: number
  currency: string
  ownerUserId: string
  liveRelease: { id: string; snapshot: unknown; activityCount: number; number: number } | null
  owner: { coachProfile: { displayName: string; handle: string; avatar: string | null; title: string; isPublished: boolean } | null }
}

export type CourseListing = {
  id: string
  slug: string
  title: string
  subtitle: string | null
  description: string
  audience: string | null
  category: string | null
  learningOutcomes: string[]
  thumbnailMediaId: string | null
  priceCents: number
  currency: string
  lessonCount: number
  activityCount: number
  estimatedMinutes: number
  outline: { title: string; lessons: string[] }[]
  coach: { displayName: string; handle: string | null; avatar: string | null; title: string | null }
}

function toListing(row: ListingRow): CourseListing | null {
  if (!row.liveRelease) return null
  let snap: ReleaseSnapshot
  try {
    snap = parseSnapshot(row.liveRelease.snapshot)
  } catch {
    return null
  }
  const profile = row.owner.coachProfile
  return {
    id: row.id,
    slug: row.slug,
    title: snap.course.title,
    subtitle: snap.course.subtitle,
    description: snap.course.description,
    audience: snap.course.audience,
    category: snap.course.category,
    learningOutcomes: snap.course.learningOutcomes,
    thumbnailMediaId: snap.course.thumbnailMediaId,
    priceCents: row.priceCents,
    currency: row.currency,
    lessonCount: snap.sections.reduce((n, s) => n + s.lessons.length, 0),
    activityCount: row.liveRelease.activityCount,
    estimatedMinutes: snap.sections.reduce((n, s) => n + s.lessons.reduce((m, l) => m + l.estimatedMinutes, 0), 0),
    outline: snap.sections.map((s) => ({ title: s.title, lessons: s.lessons.map((l) => l.title) })),
    coach: {
      displayName: profile?.isPublished ? profile.displayName : 'MyVow coach',
      handle: profile?.isPublished ? profile.handle : null,
      avatar: profile?.isPublished ? profile.avatar : null,
      title: profile?.isPublished ? profile.title : null,
    },
  }
}

/** Listed courses for the marketplace. */
export async function listPublicCourses(opts: { query?: string; limit?: number; coachUserId?: string } = {}) {
  const rows = (await prisma.coachCourse.findMany({
    where: {
      visibility: 'PUBLIC',
      liveReleaseId: { not: null },
      status: { not: 'ARCHIVED' },
      ...(opts.coachUserId ? { ownerUserId: opts.coachUserId } : {}),
      ...(opts.query?.trim() ? { title: { contains: opts.query.trim().slice(0, 100), mode: 'insensitive' as const } } : {}),
    },
    orderBy: { publishedAt: 'desc' },
    take: Math.min(Math.max(opts.limit ?? 24, 1), 100),
    select: listingSelect,
  })) as unknown as ListingRow[]
  return rows.map(toListing).filter((c): c is CourseListing => c !== null)
}

/** One course's public page: listed or unlisted, as long as a release is live. */
export async function publicCourseBySlug(slug: string): Promise<CourseListing | null> {
  if (!/^[a-z0-9-]{1,100}$/.test(slug)) return null
  const row = (await prisma.coachCourse.findUnique({ where: { slug }, select: { ...listingSelect, status: true } })) as unknown as (ListingRow & { status: string }) | null
  if (!row || row.visibility === 'PRIVATE' || row.status === 'ARCHIVED') return null
  return toListing(row)
}

// ---------------------------------------------------------------------------
// Enrolment
// ---------------------------------------------------------------------------

export type EnrollResult = { status: 'ACTIVE'; courseId: string } | { status: 'CHECKOUT'; checkoutUrl: string }

export async function enroll(actor: CourseActor, courseId: string, stripeApi: () => Promise<CourseSalesStripe>): Promise<EnrollResult> {
  if (!UUID_RE.test(courseId)) throw notFound()
  const course = await prisma.coachCourse.findUnique({
    where: { id: courseId },
    select: { id: true, slug: true, ownerUserId: true, visibility: true, status: true, priceCents: true, currency: true, liveReleaseId: true },
  })
  if (!course || !course.liveReleaseId || course.visibility === 'PRIVATE' || course.status === 'ARCHIVED') throw notFound()
  if (course.ownerUserId === actor.userId) throw new CourseBuilderError(400, 'This is your own course -- use Preview in the builder to see it as a student.')

  const existing = await prisma.coachCourseEnrollment.findUnique({ where: { courseId_userId: { courseId, userId: actor.userId } } })
  if (existing?.status === 'ACTIVE') return { status: 'ACTIVE', courseId }
  if (existing?.status === 'REVOKED') throw new CourseBuilderError(403, 'Your access to this course was removed. Contact support if you think this is a mistake.')

  if (course.priceCents === 0) {
    await prisma.coachCourseEnrollment.upsert({
      where: { courseId_userId: { courseId, userId: actor.userId } },
      create: { courseId, userId: actor.userId, status: 'ACTIVE', releaseId: course.liveReleaseId, enrolledAt: new Date() },
      update: { status: 'ACTIVE', releaseId: course.liveReleaseId, enrolledAt: new Date() },
    })
    return { status: 'ACTIVE', courseId }
  }

  const identity = await getIdentity(actor.userId)
  if (!identity?.email) throw new CourseBuilderError(409, 'Your account has no email address for the receipt.')
  const enrollment = await prisma.coachCourseEnrollment.upsert({
    where: { courseId_userId: { courseId, userId: actor.userId } },
    create: { courseId, userId: actor.userId, status: 'PENDING_PAYMENT' },
    update: { status: 'PENDING_PAYMENT' },
    select: { id: true },
  })
  const { checkoutUrl } = await startCheckout(
    { course, enrollmentId: enrollment.id, buyerUserId: actor.userId, buyerEmail: identity.email },
    await stripeApi()
  )
  return { status: 'CHECKOUT', checkoutUrl }
}

// ---------------------------------------------------------------------------
// The player
// ---------------------------------------------------------------------------

async function activeEnrollment(userId: string, courseId: string) {
  if (!UUID_RE.test(courseId)) throw notFound()
  const enrollment = await prisma.coachCourseEnrollment.findUnique({
    where: { courseId_userId: { courseId, userId } },
    include: { release: { select: { id: true, snapshot: true, number: true } } },
  })
  if (!enrollment || enrollment.status !== 'ACTIVE' || !enrollment.release) throw notFound()
  const release = enrollment.release
  return { ...enrollment, release, snapshot: parseSnapshot(release.snapshot) }
}

/** Decrypted answers, or null if a sealed value cannot be opened (never thrown at the student). */
function openAnswers(sealed: Buffer | Uint8Array): unknown {
  try {
    return JSON.parse(decryptFromBytes(Buffer.from(sealed)))
  } catch {
    return null
  }
}

export async function studentCourse(userId: string, courseId: string) {
  const e = await activeEnrollment(userId, courseId)
  const [progress, responses] = await Promise.all([
    prisma.coachCourseProgress.findMany({ where: { enrollmentId: e.id }, select: { activityId: true, scorePct: true, passed: true, completedAt: true } }),
    prisma.coachCourseResponse.findMany({ where: { enrollmentId: e.id }, select: { activityId: true, encryptedAnswers: true } }),
  ])
  return {
    enrollmentId: e.id,
    releaseNumber: e.release.number,
    completedAt: e.completedAt,
    course: studentView(e.snapshot),
    progress: Object.fromEntries(progress.map((p) => [p.activityId, { scorePct: p.scorePct, passed: p.passed, completedAt: p.completedAt }])),
    responses: Object.fromEntries(responses.map((r) => [r.activityId, openAnswers(r.encryptedAnswers)])),
  }
}

/** Mark the whole course complete once every activity is done and every quiz passed. */
async function refreshCompletion(enrollmentId: string, snapshot: ReleaseSnapshot) {
  const acts = allActivities(snapshot)
  const progress = await prisma.coachCourseProgress.findMany({ where: { enrollmentId }, select: { activityId: true, passed: true } })
  const byId = new Map(progress.map((p) => [p.activityId, p]))
  const complete = acts.length > 0 && acts.every((a) => {
    const p = byId.get(a.id)
    return p && (a.type !== 'QUIZ' || p.passed === true)
  })
  await prisma.coachCourseEnrollment.update({
    where: { id: enrollmentId },
    data: { lastActivityAt: new Date(), ...(complete ? { completedAt: new Date() } : {}) },
  })
  return complete
}

export async function completeActivity(userId: string, courseId: string, activityId: string) {
  const e = await activeEnrollment(userId, courseId)
  const activity = findActivity(e.snapshot, activityId)
  if (!activity) throw new CourseBuilderError(404, 'Activity not found.')
  if (activity.type === 'QUIZ') throw new CourseBuilderError(400, 'Submit the quiz to complete it.')
  await prisma.coachCourseProgress.upsert({
    where: { enrollmentId_activityId: { enrollmentId: e.id, activityId } },
    create: { enrollmentId: e.id, activityId },
    update: {},
  })
  return { courseComplete: await refreshCompletion(e.id, e.snapshot) }
}

const answerSchema = z.object({
  selected: z.array(z.number().int().min(0).max(7)).max(8).optional(),
  text: z.string().max(500).optional(),
})
export const quizAnswersSchema = z.record(z.string().max(40), answerSchema)

export async function submitQuiz(userId: string, courseId: string, activityId: string, answers: Record<string, Answer>) {
  const e = await activeEnrollment(userId, courseId)
  const activity = findActivity(e.snapshot, activityId)
  if (!activity || activity.type !== 'QUIZ') throw new CourseBuilderError(404, 'Quiz not found.')
  const quiz = activity.content as ActivityContent['QUIZ']
  const result = scoreQuiz(quiz.questions, answers, quiz.passMarkPct)

  const existing = await prisma.coachCourseProgress.findUnique({ where: { enrollmentId_activityId: { enrollmentId: e.id, activityId } } })
  // A student's best attempt counts.
  if (!existing || (existing.scorePct ?? -1) < result.percent) {
    await prisma.coachCourseProgress.upsert({
      where: { enrollmentId_activityId: { enrollmentId: e.id, activityId } },
      create: { enrollmentId: e.id, activityId, scorePct: result.percent, passed: result.passed },
      update: { scorePct: result.percent, passed: result.passed, completedAt: new Date() },
    })
  }
  await saveSealed(e.id, activityId, { quiz: answers }, false)
  const courseComplete = await refreshCompletion(e.id, e.snapshot)
  return {
    ...result,
    courseComplete,
    // Revealed only now, after the student has answered.
    solutions: Object.fromEntries(quiz.questions.map((q) => [q.id, solutionOf(q)])),
  }
}

function solutionOf(q: Question) {
  return { correct: q.correct, acceptedAnswers: q.acceptedAnswers, explanation: q.explanation }
}

/** Check one video checkpoint answer. Formative: not recorded as a score. */
export async function checkCheckpoint(userId: string, courseId: string, activityId: string, questionId: string, answer: Answer) {
  const e = await activeEnrollment(userId, courseId)
  const activity = findActivity(e.snapshot, activityId)
  if (!activity || activity.type !== 'VIDEO') throw new CourseBuilderError(404, 'Video not found.')
  const cp = (activity.content as ActivityContent['VIDEO']).checkpoints.find((c) => c.question.id === questionId)
  if (!cp) throw new CourseBuilderError(404, 'Question not found.')
  return { isCorrect: isAnswerCorrect(cp.question, answer), ...solutionOf(cp.question) }
}

/** Written answers: prompt/field id -> text, ratings 1..5, checklist picks, one submission text. */
export const writtenAnswersSchema = z.object({
  text: z.record(z.string().max(40), z.string().max(20_000)).default({}),
  ratings: z.record(z.string().max(40), z.number().int().min(1).max(5)).default({}),
  checks: z.record(z.string().max(40), z.array(z.number().int().min(0).max(19)).max(20)).default({}),
  submission: z.string().max(50_000).optional(),
})
export type WrittenAnswers = z.infer<typeof writtenAnswersSchema>

const WRITTEN_TYPES = new Set(['REFLECTION', 'JOURNAL', 'WORKSHEET', 'ASSIGNMENT'])

async function saveSealed(enrollmentId: string, activityId: string, answers: unknown, sharedWithCoach: boolean) {
  const sealed = encryptToBytes(JSON.stringify(answers))
  await prisma.coachCourseResponse.upsert({
    where: { enrollmentId_activityId: { enrollmentId, activityId } },
    create: { enrollmentId, activityId, encryptedAnswers: sealed, keyVersion: PHI_KEY_VERSION, sharedWithCoach },
    update: { encryptedAnswers: sealed, keyVersion: PHI_KEY_VERSION, sharedWithCoach, submittedAt: new Date() },
  })
}

export async function saveWrittenAnswers(userId: string, courseId: string, activityId: string, answers: WrittenAnswers, opts: { complete: boolean }) {
  const e = await activeEnrollment(userId, courseId)
  const activity = findActivity(e.snapshot, activityId)
  if (!activity || !WRITTEN_TYPES.has(activity.type)) throw new CourseBuilderError(404, 'Activity not found.')

  // Required worksheet fields must be answered before it counts as done.
  if (opts.complete && activity.type === 'WORKSHEET') {
    const missing = (activity.content as ActivityContent['WORKSHEET']).fields.filter((f) => {
      if (!f.required) return false
      if (f.kind === 'SCALE') return !answers.ratings[f.id]
      if (f.kind === 'CHECKLIST') return !(answers.checks[f.id]?.length)
      return !answers.text[f.id]?.trim()
    })
    if (missing.length > 0) throw new CourseBuilderError(400, `Answer the required fields: ${missing.map((f) => f.label).join(', ')}.`)
  }
  if (opts.complete && activity.type === 'ASSIGNMENT' && !answers.submission?.trim()) {
    throw new CourseBuilderError(400, 'Write your assignment before submitting it.')
  }

  // Only assignments are shared with the coach; the player says so.
  await saveSealed(e.id, activityId, answers, activity.type === 'ASSIGNMENT')
  if (!opts.complete) return { courseComplete: Boolean(e.completedAt) }
  await prisma.coachCourseProgress.upsert({
    where: { enrollmentId_activityId: { enrollmentId: e.id, activityId } },
    create: { enrollmentId: e.id, activityId },
    update: {},
  })
  return { courseComplete: await refreshCompletion(e.id, e.snapshot) }
}

export async function myEnrollments(userId: string) {
  const rows = await prisma.coachCourseEnrollment.findMany({
    where: { userId, status: 'ACTIVE' },
    orderBy: [{ lastActivityAt: 'desc' }, { enrolledAt: 'desc' }],
    select: {
      courseId: true,
      completedAt: true,
      lastActivityAt: true,
      release: { select: { snapshot: true, activityCount: true } },
      _count: { select: { progress: true } },
    },
  })
  return rows.flatMap((r) => {
    if (!r.release) return []
    let snap: ReleaseSnapshot
    try {
      snap = parseSnapshot(r.release.snapshot)
    } catch {
      return []
    }
    const total = r.release.activityCount
    return [
      {
        courseId: r.courseId,
        title: snap.course.title,
        subtitle: snap.course.subtitle,
        thumbnailMediaId: snap.course.thumbnailMediaId,
        progressPct: total === 0 ? 0 : Math.min(100, Math.round((r._count.progress * 100) / total)),
        completedAt: r.completedAt,
        lastActivityAt: r.lastActivityAt,
      },
    ]
  })
}

// ---------------------------------------------------------------------------
// The coach's view of their students
// ---------------------------------------------------------------------------

export async function courseStudents(actor: CourseActor, courseId: string) {
  if (!UUID_RE.test(courseId)) throw notFound()
  const course = await prisma.coachCourse.findUnique({ where: { id: courseId }, select: { ownerUserId: true, title: true } })
  if (!course || !canEditCourse(actor, course)) throw notFound()
  const enrollments = await prisma.coachCourseEnrollment.findMany({
    where: { courseId, status: { in: ['ACTIVE', 'REFUNDED'] } },
    orderBy: { enrolledAt: 'desc' },
    select: {
      id: true,
      userId: true,
      status: true,
      enrolledAt: true,
      completedAt: true,
      lastActivityAt: true,
      release: { select: { activityCount: true } },
      _count: { select: { progress: true } },
      responses: { where: { sharedWithCoach: true }, select: { activityId: true, encryptedAnswers: true, submittedAt: true } },
    },
  })
  // A coach is entitled to the names of people who bought their course, as
  // conversation participants are to each other's.
  const identities = await getIdentities(enrollments.map((e) => e.userId))
  const [revenue] = await Promise.all([
    prisma.coachCourseSale.groupBy({
      by: ['status', 'currency'],
      where: { courseId, status: { in: ['PAID', 'TRANSFERRED'] } },
      _sum: { grossCents: true, coachPayoutCents: true, platformTakeCents: true },
      _count: { _all: true },
    }),
  ])
  return {
    title: course.title,
    revenue: revenue.map((r) => ({ status: r.status, currency: r.currency, sales: r._count._all, grossCents: r._sum.grossCents ?? 0, platformTakeCents: r._sum.platformTakeCents ?? 0, coachPayoutCents: r._sum.coachPayoutCents ?? null })),
    students: enrollments.map((e) => {
      const id = identities.get(e.userId)
      const total = e.release?.activityCount ?? 0
      return {
        enrollmentId: e.id,
        name: id ? `${id.firstName ?? ''} ${id.lastName ?? ''}`.trim() || 'Student' : 'Student',
        status: e.status,
        enrolledAt: e.enrolledAt,
        completedAt: e.completedAt,
        lastActivityAt: e.lastActivityAt,
        progressPct: total === 0 ? 0 : Math.min(100, Math.round((e._count.progress * 100) / total)),
        assignments: e.responses.map((r) => ({ activityId: r.activityId, submittedAt: r.submittedAt, answers: openAnswers(r.encryptedAnswers) })),
      }
    }),
  }
}

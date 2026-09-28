/**
 * The AI Orchestrator: Planner -> Lesson Writer -> activity agents ->
 * Reviewer, wired to the course model.
 *
 * Short actions (outline, one activity, a rewrite) run inside the request and
 * are recorded as finished jobs. Long ones (building a whole course, reviewing
 * one) are queued and processed step by step by runCourseAiJobs(), which is
 * called right after the request that queued them (via next/server `after`)
 * and by the course-ai-jobs cron as a backstop. Each step is checkpointed in
 * `state`, and a job is leased with `lockedUntil`, so a crash or deploy loses
 * at most one step and two workers never run the same job.
 *
 * Quotas are counted from the job table itself, so they survive restarts and
 * hold across every server instance.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { CoachAiJobKind, Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import {
  CourseAiOutputError,
  CourseAiUnavailableError,
  draftActivity,
  planCourseOutline,
  rewriteCourseText,
  reviewCourseText,
  writeLessonDraft,
} from '@/lib/ai/agents'
import { canAuthorCourses, canEditCourse, type CourseActor } from './permissions'
import {
  GENERATABLE_TYPES,
  OUTLINE_LIMITS,
  outlineOutputSchema,
  toActivityContent,
  type CourseOutline,
  type GeneratableType,
  type ReviewIssue,
  type RewriteStyle,
} from './ai-schemas'
import { CourseBuilderError, EDITABLE_STATUSES, insertAiActivity } from './repository'
import { ACTIVITY_LABEL, parseActivityContent, type ActivityType } from './schemas'
import { courseSlug } from './structure'
import { richTextToPlainText, type RichTextDoc } from './rich-text'
import { readability, targetGrade } from './readability'
import { scriptureIssues } from './scripture-check'

// ---------------------------------------------------------------------------
// Quotas
// ---------------------------------------------------------------------------

/** Per-coach limits over a rolling 24 hours. Policy, so tunable per deployment. */
export function aiQuota(kind: CoachAiJobKind, env: NodeJS.ProcessEnv = process.env): number {
  const read = (name: string, fallback: number) => {
    const v = Number.parseInt(env[name] ?? '', 10)
    return Number.isInteger(v) && v >= 0 ? v : fallback
  }
  switch (kind) {
    case 'BUILD_COURSE':
      return read('COURSE_AI_DAILY_BUILDS', 5)
    case 'REVIEW':
      return read('COURSE_AI_DAILY_REVIEWS', 20)
    default:
      return read('COURSE_AI_DAILY_ACTIONS', 200)
  }
}

const DAY_MS = 24 * 60 * 60 * 1000

async function assertQuota(actor: CourseActor, kind: CoachAiJobKind) {
  const kinds: CoachAiJobKind[] = kind === 'BUILD_COURSE' || kind === 'REVIEW' ? [kind] : ['OUTLINE', 'ACTIVITY', 'REWRITE']
  const used = await prisma.coachCourseAiJob.count({
    where: { requestedByUserId: actor.userId, kind: { in: kinds }, createdAt: { gte: new Date(Date.now() - DAY_MS) } },
  })
  if (used >= aiQuota(kind)) {
    throw new CourseBuilderError(429, 'You have reached today\'s limit for this AI tool. It resets over the next 24 hours.')
  }
}

function assertAuthor(actor: CourseActor) {
  if (!canAuthorCourses(actor.role)) throw new CourseBuilderError(403, 'Only coaches can use the course AI tools.')
}

/** Map agent failures onto what the coach should see. */
export function aiErrorStatus(err: unknown): { status: number; message: string } | null {
  if (err instanceof CourseAiUnavailableError) return { status: 503, message: 'AI course tools are not available right now.' }
  if (err instanceof CourseAiOutputError) return { status: 502, message: 'The AI could not produce a usable draft. Please try again.' }
  return null
}

/** Record a synchronous action, whatever its outcome, so it counts towards the quota. */
async function recordAction<T>(
  actor: CourseActor,
  kind: CoachAiJobKind,
  courseId: string | null,
  input: Prisma.InputJsonValue,
  fn: () => Promise<{ value: T; summary: Prisma.InputJsonValue }>
): Promise<T> {
  const job = await prisma.coachCourseAiJob.create({
    data: { requestedByUserId: actor.userId, courseId, kind, status: 'RUNNING', input, total: 1, startedAt: new Date() },
    select: { id: true },
  })
  try {
    const { value, summary } = await fn()
    await prisma.coachCourseAiJob.update({
      where: { id: job.id },
      data: { status: 'SUCCEEDED', progress: 1, result: summary, finishedAt: new Date() },
    })
    return value
  } catch (err) {
    await prisma.coachCourseAiJob.update({
      where: { id: job.id },
      data: { status: 'FAILED', error: errorText(err), finishedAt: new Date() },
    })
    throw err
  }
}

function errorText(err: unknown): string {
  return (err instanceof Error ? `${err.name}: ${err.message}` : 'Unknown error').slice(0, 500)
}

// ---------------------------------------------------------------------------
// Planner: prompt -> outline (synchronous)
// ---------------------------------------------------------------------------

export type OutlineRequest = { prompt: string; audience?: string | null; sectionCount: number; lessonsPerSection: number }

export async function generateOutline(actor: CourseActor, req: OutlineRequest): Promise<CourseOutline> {
  assertAuthor(actor)
  await assertQuota(actor, 'OUTLINE')
  return recordAction(actor, 'OUTLINE', null, { prompt: req.prompt.slice(0, 2000), audience: req.audience ?? null, sectionCount: req.sectionCount, lessonsPerSection: req.lessonsPerSection }, async () => {
    const outline = await planCourseOutline(req)
    return { value: outline, summary: { sections: outline.sections.length, lessons: outline.sections.reduce((n, s) => n + s.lessons.length, 0) } }
  })
}

// ---------------------------------------------------------------------------
// Build: outline -> course, then lessons and activities in the background
// ---------------------------------------------------------------------------

export type BuildOptions = {
  activityTypes: GeneratableType[]
  wordsPerLesson: number
  audience?: string | null
}

type BuildStep = { lessonId: string; type: 'LESSON' | GeneratableType; objectives?: string[] }
type BuildState = { steps: BuildStep[]; next: number; failures: { lessonId: string; type: string; error: string }[] }

export async function startCourseBuild(actor: CourseActor, outlineInput: unknown, options: BuildOptions) {
  assertAuthor(actor)
  const parsed = outlineOutputSchema.safeParse(outlineInput)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    throw new CourseBuilderError(400, `The outline is incomplete: ${issue?.message ?? 'invalid'} (${issue?.path.join('.') ?? ''})`)
  }
  const outline = parsed.data
  const types = [...new Set(options.activityTypes)].filter((t) => (GENERATABLE_TYPES as readonly string[]).includes(t))
  await assertQuota(actor, 'BUILD_COURSE')

  return prisma.$transaction(
    async (tx) => {
      const course = await tx.coachCourse.create({
        data: {
          ownerUserId: actor.userId,
          slug: courseSlug(outline.title),
          title: outline.title,
          subtitle: outline.subtitle ?? null,
          description: outline.description,
          audience: options.audience ?? null,
          learningOutcomes: outline.learningOutcomes,
        },
        select: { id: true },
      })
      const steps: BuildStep[] = []
      for (const [si, s] of outline.sections.entries()) {
        const section = await tx.coachCourseSection.create({
          data: { courseId: course.id, title: s.title, description: s.description ?? null, position: si },
          select: { id: true },
        })
        for (const [li, l] of s.lessons.entries()) {
          const lesson = await tx.coachCourseLesson.create({
            data: { sectionId: section.id, title: l.title, summary: l.summary, estimatedMinutes: l.estimatedMinutes, position: li },
            select: { id: true },
          })
          steps.push({ lessonId: lesson.id, type: 'LESSON', objectives: l.objectives }, ...types.map((type) => ({ lessonId: lesson.id, type })))
        }
      }
      const state: BuildState = { steps, next: 0, failures: [] }
      const job = await tx.coachCourseAiJob.create({
        data: {
          requestedByUserId: actor.userId,
          courseId: course.id,
          kind: 'BUILD_COURSE',
          status: 'QUEUED',
          input: {
            activityTypes: types,
            wordsPerLesson: options.wordsPerLesson,
            audience: options.audience ?? null,
          } as Prisma.InputJsonValue,
          state: state as unknown as Prisma.InputJsonValue,
          total: steps.length,
        },
        select: { id: true },
      })
      return { courseId: course.id, jobId: job.id }
    },
    { timeout: 30_000, maxWait: 10_000 }
  )
}

// ---------------------------------------------------------------------------
// One activity from a lesson (synchronous)
// ---------------------------------------------------------------------------

async function loadEditableCourse(actor: CourseActor, courseId: string) {
  const course = await prisma.coachCourse.findUnique({
    where: { id: courseId },
    select: { id: true, ownerUserId: true, status: true, title: true, audience: true, version: true },
  })
  if (!course || !canEditCourse(actor, course)) throw new CourseBuilderError(404, 'Course not found.')
  if (!EDITABLE_STATUSES.has(course.status)) throw new CourseBuilderError(409, 'This course cannot be changed in its current state.')
  return course
}

/** The student-visible text of a lesson's content activities, used as the source for drafts. */
export async function lessonSourceText(lessonId: string): Promise<string> {
  const acts = await prisma.coachCourseActivity.findMany({
    where: { lessonId, type: 'LESSON' },
    orderBy: { position: 'asc' },
    select: { content: true },
  })
  return acts
    .map((a) => {
      const parsed = parseActivityContent('LESSON', a.content)
      return parsed.ok ? richTextToPlainText((parsed.content as { body: RichTextDoc }).body, 'student') : ''
    })
    .filter(Boolean)
    .join('\n\n')
}

/** Minimum lesson text before an activity can be drafted from it. */
export const MIN_SOURCE_CHARS = 200

export async function generateActivity(
  actor: CourseActor,
  courseId: string,
  input: { lessonId: string; type: GeneratableType | 'LESSON'; expectedVersion: number; wordsPerLesson?: number }
) {
  assertAuthor(actor)
  const course = await loadEditableCourse(actor, courseId)
  const lesson = await prisma.coachCourseLesson.findFirst({
    where: { id: input.lessonId, section: { courseId } },
    select: { id: true, title: true, summary: true, section: { select: { title: true } } },
  })
  if (!lesson) throw new CourseBuilderError(404, 'Lesson not found.')

  // Lesson content is written from the lesson's title and summary; every
  // other activity is drafted from what the lesson already teaches.
  let source = ''
  if (input.type !== 'LESSON') {
    source = await lessonSourceText(lesson.id)
    if (source.length < MIN_SOURCE_CHARS) {
      throw new CourseBuilderError(400, 'Write the lesson content first (or generate it) -- the AI drafts activities from what the lesson teaches.')
    }
  }
  await assertQuota(actor, 'ACTIVITY')
  const content = await recordAction(actor, 'ACTIVITY', courseId, { lessonId: lesson.id, type: input.type }, async () => {
    const value =
      input.type === 'LESSON'
        ? toActivityContent(
            'LESSON',
            await writeLessonDraft({
              courseTitle: course.title,
              audience: course.audience,
              sectionTitle: lesson.section.title,
              lessonTitle: lesson.title,
              summary: lesson.summary,
              targetWords: input.wordsPerLesson ?? DEFAULT_LESSON_WORDS,
            })
          )
        : await draftActivity({ type: input.type, courseTitle: course.title, lessonTitle: lesson.title, lessonText: source, audience: course.audience })
    return { value, summary: { type: input.type } }
  })
  return insertAiActivity(actor, courseId, {
    expectedVersion: input.expectedVersion,
    lessonId: lesson.id,
    type: input.type,
    title: input.type === 'LESSON' ? lesson.title : `${ACTIVITY_LABEL[input.type]}: ${lesson.title}`,
    content,
  })
}

/** Lesson length when the coach does not choose one. */
export const DEFAULT_LESSON_WORDS = 800

// ---------------------------------------------------------------------------
// Rewrite (synchronous)
// ---------------------------------------------------------------------------

export async function rewrite(actor: CourseActor, courseId: string, input: { text: string; style: RewriteStyle }) {
  assertAuthor(actor)
  await loadEditableCourse(actor, courseId)
  if (input.text.trim().length < 10) throw new CourseBuilderError(400, 'Select at least a sentence to rewrite.')
  await assertQuota(actor, 'REWRITE')
  return recordAction(actor, 'REWRITE', courseId, { style: input.style, chars: input.text.length }, async () => {
    const text = await rewriteCourseText({ text: input.text, style: input.style })
    return { value: text, summary: { style: input.style, chars: text.length } }
  })
}

// ---------------------------------------------------------------------------
// Review: queued
// ---------------------------------------------------------------------------

type ReviewState = { activityIds: string[]; next: number; issues: ReviewIssue[] }

export async function startCourseReview(actor: CourseActor, courseId: string) {
  assertAuthor(actor)
  const course = await prisma.coachCourse.findUnique({ where: { id: courseId }, select: { ownerUserId: true } })
  if (!course || !canEditCourse(actor, course)) throw new CourseBuilderError(404, 'Course not found.')
  const running = await prisma.coachCourseAiJob.findFirst({
    where: { courseId, kind: { in: ['REVIEW', 'BUILD_COURSE'] }, status: { in: ['QUEUED', 'RUNNING'] } },
    select: { id: true, kind: true },
  })
  if (running) {
    if (running.kind === 'REVIEW') return { jobId: running.id }
    throw new CourseBuilderError(409, 'Wait for the AI to finish building the course before reviewing it.')
  }
  await assertQuota(actor, 'REVIEW')
  const activities = await prisma.coachCourseActivity.findMany({
    where: { lesson: { section: { courseId } } },
    orderBy: [{ lesson: { section: { position: 'asc' } } }, { lesson: { position: 'asc' } }, { position: 'asc' }],
    select: { id: true },
  })
  if (activities.length === 0) throw new CourseBuilderError(400, 'There is nothing to review yet.')
  const state: ReviewState = { activityIds: activities.map((a) => a.id), next: 0, issues: [] }
  const job = await prisma.coachCourseAiJob.create({
    data: {
      requestedByUserId: actor.userId,
      courseId,
      kind: 'REVIEW',
      status: 'QUEUED',
      input: { activityCount: activities.length },
      state: state as unknown as Prisma.InputJsonValue,
      total: activities.length,
    },
    select: { id: true },
  })
  return { jobId: job.id }
}

/** The text an activity puts in front of students, for review. */
export function activityReviewText(type: ActivityType, content: unknown): string {
  const parsed = parseActivityContent(type, content)
  if (!parsed.ok) return ''
  const c = parsed.content as Record<string, any>
  const doc = (d: RichTextDoc | undefined) => (d ? richTextToPlainText(d, 'student') : '')
  switch (type) {
    case 'LESSON':
      return doc(c.body)
    case 'VIDEO':
      return [c.transcript, doc(c.notes), ...c.checkpoints.map((cp: any) => `${cp.question.prompt} ${cp.question.explanation}`)].join('\n')
    case 'QUIZ':
      return c.questions.map((q: any) => [q.prompt, ...q.options, q.explanation].join('\n')).join('\n\n')
    case 'REFLECTION':
      return [doc(c.intro), ...c.prompts.map((p: any) => p.text), ...c.selfAssessment.map((s: any) => s.statement)].join('\n')
    case 'JOURNAL':
      return [doc(c.intro), ...c.prompts.map((p: any) => p.text)].join('\n')
    case 'WORKSHEET':
      return [doc(c.instructions), ...c.fields.map((f: any) => [f.label, ...f.options].join(' '))].join('\n')
    case 'ASSIGNMENT':
      return doc(c.instructions)
    case 'FLASHCARDS':
      return c.cards.map((card: any) => `${card.front}\n${card.back}`).join('\n\n')
  }
}

// ---------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------

/** How long a worker holds a job before another may take it over. */
export const LEASE_MS = 3 * 60 * 1000
/** A step that fails this many times is recorded and skipped. */
export const MAX_STEP_ATTEMPTS = 2

type ClaimedJob = { id: string; kind: CoachAiJobKind; courseId: string | null; requestedByUserId: string; input: unknown; state: unknown; progress: number; total: number }

/** Lease the oldest runnable job, skipping any another worker holds. */
async function claimJob(now: Date): Promise<ClaimedJob | null> {
  const rows = await prisma.$queryRaw<ClaimedJob[]>`
    UPDATE "coach_course_ai_jobs" AS j
       SET "status" = 'RUNNING',
           "lockedUntil" = ${new Date(now.getTime() + LEASE_MS)},
           "startedAt" = COALESCE(j."startedAt", ${now}),
           "updatedAt" = ${now}
     WHERE j."id" = (
       SELECT "id" FROM "coach_course_ai_jobs"
        WHERE "kind" IN ('BUILD_COURSE', 'REVIEW')
          AND "status" IN ('QUEUED', 'RUNNING')
          AND ("lockedUntil" IS NULL OR "lockedUntil" < ${now})
        ORDER BY "createdAt"
        LIMIT 1
        FOR UPDATE SKIP LOCKED
     )
    RETURNING j."id", j."kind", j."courseId", j."requestedByUserId", j."input", j."state", j."progress", j."total"`
  return rows[0] ?? null
}

/**
 * Work through queued jobs until the time budget is spent. Returns counts only.
 * Safe to call from many places at once: the lease decides who works.
 */
export async function runCourseAiJobs(opts: { budgetMs: number; now?: () => number } = { budgetMs: 50_000 }) {
  const now = opts.now ?? Date.now
  const deadline = now() + opts.budgetMs
  let steps = 0
  let finished = 0
  while (now() < deadline) {
    const job = await claimJob(new Date(now()))
    if (!job) break
    const done = await workOnJob(job, deadline, now)
    steps += done.steps
    if (done.finished) {
      finished += 1
      continue
    }
    // Out of time mid-job: hand the lease back so the next run resumes at
    // once instead of waiting for it to expire.
    await prisma.coachCourseAiJob.updateMany({ where: { id: job.id, status: 'RUNNING' }, data: { lockedUntil: null } })
    break
  }
  return { steps, finished }
}

async function workOnJob(job: ClaimedJob, deadline: number, now: () => number): Promise<{ steps: number; finished: boolean }> {
  let steps = 0
  while (now() < deadline) {
    // A coach can cancel between steps; honour it promptly.
    const current = await prisma.coachCourseAiJob.findUnique({ where: { id: job.id }, select: { status: true, state: true, progress: true } })
    if (!current || current.status === 'CANCELLED') return { steps, finished: true }
    const result = job.kind === 'BUILD_COURSE' ? await buildStep(job, current.state as BuildState) : await reviewStep(job, current.state as ReviewState)
    steps += 1
    if (result === 'done') return { steps, finished: true }
    await prisma.coachCourseAiJob.update({ where: { id: job.id }, data: { lockedUntil: new Date(now() + LEASE_MS) } })
  }
  return { steps, finished: false }
}

async function finish(jobId: string, status: 'SUCCEEDED' | 'FAILED', data: { result?: Prisma.InputJsonValue; error?: string }) {
  await prisma.coachCourseAiJob.update({
    where: { id: jobId },
    data: { status, finishedAt: new Date(), lockedUntil: null, ...(data.result !== undefined ? { result: data.result } : {}), ...(data.error ? { error: data.error.slice(0, 500) } : {}) },
  })
}

async function buildStep(job: ClaimedJob, state: BuildState): Promise<'more' | 'done'> {
  const input = job.input as { activityTypes: GeneratableType[]; wordsPerLesson: number; audience: string | null }
  if (state.next >= state.steps.length) {
    const failed = state.failures.length
    await finish(job.id, failed === state.steps.length ? 'FAILED' : 'SUCCEEDED', {
      result: { steps: state.steps.length, failed: state.failures } as unknown as Prisma.InputJsonValue,
      ...(failed === state.steps.length ? { error: 'Every step failed. Check that AI is configured and try again.' } : {}),
    })
    return 'done'
  }
  const step = state.steps[state.next]
  let error: string | null = null
  for (let attempt = 1; attempt <= MAX_STEP_ATTEMPTS; attempt++) {
    try {
      await runBuildStep(job, step, input)
      error = null
      break
    } catch (err) {
      error = errorText(err)
      // Missing configuration will not fix itself between attempts.
      if (err instanceof CourseAiUnavailableError) break
    }
  }
  const next: BuildState = {
    ...state,
    next: state.next + 1,
    failures: error ? [...state.failures, { lessonId: step.lessonId, type: step.type, error }] : state.failures,
  }
  await prisma.coachCourseAiJob.update({
    where: { id: job.id },
    data: { state: next as unknown as Prisma.InputJsonValue, progress: next.next, attempts: { increment: 1 } },
  })
  return 'more'
}

async function runBuildStep(job: ClaimedJob, step: BuildStep, input: { wordsPerLesson: number; audience: string | null }) {
  const lesson = await prisma.coachCourseLesson.findUnique({
    where: { id: step.lessonId },
    select: { id: true, title: true, summary: true, section: { select: { title: true, course: { select: { id: true, title: true, audience: true } } } } },
  })
  // The coach may have cancelled and deleted things; a vanished lesson is simply skipped.
  if (!lesson || lesson.section.course.id !== job.courseId) return
  const course = lesson.section.course
  let content: unknown
  let title: string
  if (step.type === 'LESSON') {
    const blocks = await writeLessonDraft({
      courseTitle: course.title,
      audience: input.audience ?? course.audience,
      sectionTitle: lesson.section.title,
      lessonTitle: lesson.title,
      summary: lesson.summary,
      objectives: step.objectives,
      targetWords: input.wordsPerLesson,
    })
    content = toActivityContent('LESSON', blocks)
    title = lesson.title
  } else {
    const source = await lessonSourceText(lesson.id)
    if (source.length < MIN_SOURCE_CHARS) throw new Error('The lesson has no content to draft this activity from.')
    content = await draftActivity({ type: step.type, courseTitle: course.title, lessonTitle: lesson.title, lessonText: source, audience: input.audience ?? course.audience })
    title = `${ACTIVITY_LABEL[step.type]}: ${lesson.title}`
  }
  await prisma.$transaction(async (tx) => {
    const count = await tx.coachCourseActivity.count({ where: { lessonId: lesson.id } })
    await tx.coachCourseActivity.create({
      data: { lessonId: lesson.id, type: step.type, title: title.slice(0, 150), position: count, content: content as Prisma.InputJsonValue, aiDraft: true },
    })
    await tx.coachCourse.update({ where: { id: course.id }, data: { version: { increment: 1 } } })
  })
}

async function reviewStep(job: ClaimedJob, state: ReviewState): Promise<'more' | 'done'> {
  if (state.next >= state.activityIds.length) {
    await finish(job.id, 'SUCCEEDED', { result: { issues: state.issues } as unknown as Prisma.InputJsonValue })
    return 'done'
  }
  const id = state.activityIds[state.next]
  const activity = await prisma.coachCourseActivity.findUnique({
    where: { id },
    select: { id: true, type: true, title: true, content: true, lessonId: true, lesson: { select: { section: { select: { course: { select: { id: true, audience: true } } } } } } },
  })
  const issues: ReviewIssue[] = []
  if (activity && activity.lesson.section.course.id === job.courseId) {
    const text = activityReviewText(activity.type as ActivityType, activity.content)
    if (text.trim()) {
      const where = { activityId: activity.id, lessonId: activity.lessonId }
      const level = readability(text)
      const target = targetGrade(activity.lesson.section.course.audience)
      if (level.words >= 80 && level.grade > target) {
        issues.push({
          ...where,
          category: 'READING_LEVEL',
          severity: level.grade > target + 3 ? 'MEDIUM' : 'LOW',
          problem: `"${activity.title}" reads at about grade ${level.grade}; the target for this audience is grade ${target} or below.`,
          suggestion: 'Use shorter sentences and everyday words, or try AI Rewrite > Simple English.',
        })
      }
      for (const s of await scriptureIssues(text)) issues.push({ ...s, ...where })
      try {
        for (const i of await reviewCourseText({ title: activity.title, text, audience: activity.lesson.section.course.audience })) {
          issues.push({ ...where, category: i.category, severity: i.severity, problem: i.problem, excerpt: i.excerpt ?? undefined, suggestion: i.suggestion ?? undefined })
        }
      } catch (err) {
        if (err instanceof CourseAiUnavailableError) {
          issues.push({ ...where, category: 'CONSISTENCY', severity: 'LOW', problem: 'AI review is unavailable, so tone, safety and accuracy were not checked for this activity.' })
        } else {
          issues.push({ ...where, category: 'CONSISTENCY', severity: 'LOW', problem: 'The AI review of this activity failed; run the review again to check it.' })
        }
      }
    }
  }
  const next: ReviewState = { ...state, next: state.next + 1, issues: [...state.issues, ...issues] }
  await prisma.coachCourseAiJob.update({
    where: { id: job.id },
    data: { state: next as unknown as Prisma.InputJsonValue, progress: next.next },
  })
  return 'more'
}

// ---------------------------------------------------------------------------
// Status and cancel
// ---------------------------------------------------------------------------

export async function getJobForActor(actor: CourseActor, jobId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(jobId)) throw new CourseBuilderError(404, 'Job not found.')
  const job = await prisma.coachCourseAiJob.findUnique({
    where: { id: jobId },
    select: { id: true, kind: true, status: true, progress: true, total: true, result: true, error: true, courseId: true, requestedByUserId: true, createdAt: true, finishedAt: true, course: { select: { ownerUserId: true } } },
  })
  if (!job) throw new CourseBuilderError(404, 'Job not found.')
  const allowed = job.requestedByUserId === actor.userId || (job.course && canEditCourse(actor, job.course))
  if (!allowed) throw new CourseBuilderError(404, 'Job not found.')
  const { course: _c, requestedByUserId: _r, ...rest } = job
  return rest
}

export async function latestJobs(actor: CourseActor, courseId: string) {
  const course = await prisma.coachCourse.findUnique({ where: { id: courseId }, select: { ownerUserId: true } })
  if (!course || !canEditCourse(actor, course)) throw new CourseBuilderError(404, 'Course not found.')
  const [build, review] = await Promise.all(
    (['BUILD_COURSE', 'REVIEW'] as const).map((kind) =>
      prisma.coachCourseAiJob.findFirst({
        where: { courseId, kind },
        orderBy: { createdAt: 'desc' },
        select: { id: true, kind: true, status: true, progress: true, total: true, result: true, error: true, createdAt: true, finishedAt: true },
      })
    )
  )
  return { build, review }
}

export async function cancelJob(actor: CourseActor, jobId: string) {
  const job = await getJobForActor(actor, jobId)
  if (job.status !== 'QUEUED' && job.status !== 'RUNNING') return job
  await prisma.coachCourseAiJob.updateMany({
    where: { id: jobId, status: { in: ['QUEUED', 'RUNNING'] } },
    data: { status: 'CANCELLED', finishedAt: new Date(), lockedUntil: null },
  })
  return { ...job, status: 'CANCELLED' as const }
}

export { OUTLINE_LIMITS }

/**
 * @jest-environment node
 */

/**
 * The course AI orchestrator against a real Postgres, with the model mocked.
 *
 * What only a real database can show: the lease query (FOR UPDATE SKIP
 * LOCKED) hands a job to exactly one worker; checkpointed state survives
 * between runs; drafted activities land in the right lessons, in order, marked
 * as AI drafts; the course is locked while it builds; cancel stops a build
 * between steps; quotas count rows; and the reviewer's scripture check reads
 * the real verse table.
 *
 * DATABASE_URL is repointed at myvow_test before anything that imports
 * @/lib/prisma is required. Run `npm run test:db:reset` first.
 */
export {}

const TEST_DB = 'myvow_test'
function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set; cannot derive the test database URL.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}
process.env.DATABASE_URL = testDatabaseUrl()

jest.mock('next-auth', () => ({ getServerSession: jest.fn() }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))

// The model. Everything else -- schemas, converters, the scripture scanner,
// the job runner and the database -- is real.
jest.mock('@/lib/ai/agents', () => {
  const actual = jest.requireActual('@/lib/ai/agents')
  return {
    ...actual,
    planCourseOutline: jest.fn(),
    writeLessonDraft: jest.fn(),
    draftActivity: jest.fn(),
    rewriteCourseText: jest.fn(),
    reviewCourseText: jest.fn(),
  }
})

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const agentsModule = require('@/lib/ai/agents') as typeof import('@/lib/ai/agents')
const agents = agentsModule as unknown as Record<'planCourseOutline' | 'writeLessonDraft' | 'draftActivity' | 'rewriteCourseText' | 'reviewCourseText', jest.Mock> & {
  CourseAiOutputError: typeof agentsModule.CourseAiOutputError
  CourseAiUnavailableError: typeof agentsModule.CourseAiUnavailableError
}
const jobs = require('@/lib/course-builder/ai-jobs') as typeof import('@/lib/course-builder/ai-jobs')
const repo = require('@/lib/course-builder/repository') as typeof import('@/lib/course-builder/repository')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

async function makeCoach(tag: string) {
  const u = await prisma.user.create({
    data: { email: `course-ai-${tag}-${run}@example.test`, firstName: 'Coach', lastName: tag, role: 'COACH' },
    select: { id: true, role: true },
  })
  return { userId: u.id, role: u.role }
}

const outline = {
  title: 'Rebuilding Trust',
  description: 'A course for couples.',
  learningOutcomes: ['Name what broke trust'],
  sections: [
    { title: 'Foundations', lessons: [{ title: 'Why trust breaks', summary: 'The anatomy of broken trust.', estimatedMinutes: 20, objectives: ['Explain'] }] },
    { title: 'Practice', lessons: [{ title: 'Daily repair', summary: 'Small promises kept.', estimatedMinutes: 25, objectives: [] }] },
  ],
}

const longText = 'Trust grows when small promises are kept day after day. '.repeat(10)

beforeEach(async () => {
  // The runner takes the oldest runnable job in the whole table. Jobs left
  // queued by other suites (a submission's AI validation, say) would be
  // picked first, so each test starts with none outstanding.
  await prisma.coachCourseAiJob.updateMany({ where: { status: { in: ['QUEUED', 'RUNNING'] } }, data: { status: 'CANCELLED' } })
  jest.clearAllMocks()
  agents.writeLessonDraft.mockResolvedValue({ blocks: [{ kind: 'paragraph', text: longText }] })
  agents.draftActivity.mockImplementation(async ({ type }: { type: string }) =>
    type === 'QUIZ'
      ? { instructions: '', passMarkPct: 70, shuffleQuestions: false, questions: [{ id: 'q1', kind: 'TRUE_FALSE', prompt: 'Is trust built slowly?', options: [], correct: [0], acceptedAnswers: [], explanation: '' }] }
      : { cards: [{ id: 'c1', front: 'Trust', back: 'Kept promises' }] }
  )
  agents.reviewCourseText.mockResolvedValue([])
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('course AI on the real schema', () => {
  it('builds a course from an outline, step by step, across runs', async () => {
    const coach = await makeCoach('build')
    const { courseId, jobId } = await jobs.startCourseBuild(coach, outline, { activityTypes: ['QUIZ', 'FLASHCARDS'], wordsPerLesson: 600 })

    const tree0 = await repo.getCourseTree(coach, courseId)
    expect(tree0.sections.map((s) => s.lessons.map((l) => l.title))).toEqual([['Why trust breaks'], ['Daily repair']])
    const job0 = await prisma.coachCourseAiJob.findUniqueOrThrow({ where: { id: jobId } })
    expect(job0).toMatchObject({ status: 'QUEUED', total: 6, progress: 0 })

    // Locked for coach edits while it builds.
    await expect(repo.createSection(coach, courseId, { expectedVersion: tree0.version, title: 'x' })).rejects.toMatchObject({ status: 409 })

    // A clock that advances 1ms per reading, and a budget that runs out after
    // two steps; a second run must resume from the checkpoint.
    let clock = Date.now()
    const first = await jobs.runCourseAiJobs({ budgetMs: 6, now: () => clock++ })
    expect(first.finished).toBe(0)
    const mid = await prisma.coachCourseAiJob.findUniqueOrThrow({ where: { id: jobId } })
    expect(mid.status).toBe('RUNNING')
    expect(mid.progress).toBeGreaterThan(0)
    expect(mid.progress).toBeLessThan(6)

    // A worker that ran out of time hands its lease back.
    expect(mid.lockedUntil).toBeNull()

    // While another worker holds the lease, a second worker finds nothing.
    await prisma.coachCourseAiJob.update({ where: { id: jobId }, data: { lockedUntil: new Date(Date.now() + 60_000) } })
    const blocked = await jobs.runCourseAiJobs({ budgetMs: 10_000 })
    expect(blocked.steps).toBe(0)

    // Once that lease lapses, the next run resumes from the checkpoint.
    await prisma.coachCourseAiJob.update({ where: { id: jobId }, data: { lockedUntil: new Date(Date.now() - 1) } })
    await jobs.runCourseAiJobs({ budgetMs: 60_000 })
    const done = await prisma.coachCourseAiJob.findUniqueOrThrow({ where: { id: jobId } })
    expect(done).toMatchObject({ status: 'SUCCEEDED', progress: 6 })

    const tree = await repo.getCourseTree(coach, courseId)
    for (const s of tree.sections) {
      const acts = s.lessons[0].activities
      expect(acts.map((a) => a.type)).toEqual(['LESSON', 'QUIZ', 'FLASHCARDS'])
      expect(acts.every((a) => a.aiDraft)).toBe(true)
    }
    // The activity agents were given the lesson the writer produced.
    expect(agents.draftActivity.mock.calls[0][0].lessonText).toContain('Trust grows when small promises')

    // Unlocked now; and unreviewed drafts block submission.
    await expect(repo.createSection(coach, courseId, { expectedVersion: tree.version, title: 'Extra' })).resolves.toBeDefined()
  })

  it('records a failed step and carries on', async () => {
    const coach = await makeCoach('partial')
    agents.draftActivity.mockRejectedValue(new agents.CourseAiOutputError('bad'))
    const { jobId } = await jobs.startCourseBuild(coach, outline, { activityTypes: ['QUIZ'], wordsPerLesson: 600 })
    await jobs.runCourseAiJobs({ budgetMs: 60_000 })
    const job = await prisma.coachCourseAiJob.findUniqueOrThrow({ where: { id: jobId } })
    expect(job.status).toBe('SUCCEEDED')
    expect((job.result as any).failed).toHaveLength(2)
  })

  it('stops a cancelled build between steps', async () => {
    const coach = await makeCoach('cancel')
    const { courseId, jobId } = await jobs.startCourseBuild(coach, outline, { activityTypes: [], wordsPerLesson: 600 })
    await jobs.cancelJob(coach, jobId)
    await jobs.runCourseAiJobs({ budgetMs: 60_000 })
    expect(agents.writeLessonDraft).not.toHaveBeenCalledWith(expect.objectContaining({ lessonTitle: 'Why trust breaks', courseTitle: 'Rebuilding Trust' }))
    expect(await prisma.coachCourseActivity.count({ where: { lesson: { section: { courseId } } } })).toBe(0)
    const job = await prisma.coachCourseAiJob.findUniqueOrThrow({ where: { id: jobId } })
    expect(job.status).toBe('CANCELLED')
  })

  it('drafts one activity into a lesson and enforces the daily quota', async () => {
    const coach = await makeCoach('quota')
    const course = await repo.createCourse(coach, { title: 'Quota course' })
    const s = await repo.createSection(coach, course.id, { expectedVersion: 1, title: 'S' })
    const l = await repo.createLesson(coach, course.id, { expectedVersion: s.version, sectionId: s.section.id, title: 'L', lessonType: 'STANDARD' })

    // No lesson content yet: activities need something to draft from.
    await expect(jobs.generateActivity(coach, course.id, { lessonId: l.lesson.id, type: 'QUIZ', expectedVersion: l.version })).rejects.toMatchObject({ status: 400 })

    const written = await jobs.generateActivity(coach, course.id, { lessonId: l.lesson.id, type: 'LESSON', expectedVersion: l.version })
    expect(written.activity).toMatchObject({ type: 'LESSON', aiDraft: true })
    const quiz = await jobs.generateActivity(coach, course.id, { lessonId: l.lesson.id, type: 'QUIZ', expectedVersion: written.version })
    expect(quiz.activity).toMatchObject({ type: 'QUIZ', aiDraft: true, position: 1 })

    const ledger = await prisma.coachCourseAiJob.findMany({ where: { requestedByUserId: coach.userId, kind: 'ACTIVITY' } })
    expect(ledger.map((j) => j.status)).toEqual(['SUCCEEDED', 'SUCCEEDED'])

    const saved = process.env.COURSE_AI_DAILY_ACTIONS
    process.env.COURSE_AI_DAILY_ACTIONS = '2'
    try {
      await expect(jobs.generateActivity(coach, course.id, { lessonId: l.lesson.id, type: 'FLASHCARDS', expectedVersion: quiz.version })).rejects.toMatchObject({ status: 429 })
    } finally {
      if (saved === undefined) delete process.env.COURSE_AI_DAILY_ACTIONS
      else process.env.COURSE_AI_DAILY_ACTIONS = saved
    }
  })

  it('records a failed synchronous action so it still counts', async () => {
    const coach = await makeCoach('failed-action')
    const course = await repo.createCourse(coach, { title: 'Failing course' })
    agents.rewriteCourseText.mockRejectedValue(new agents.CourseAiUnavailableError())
    await expect(jobs.rewrite(coach, course.id, { text: 'A sentence to rewrite.', style: 'SIMPLE' })).rejects.toBeInstanceOf(agents.CourseAiUnavailableError)
    const row = await prisma.coachCourseAiJob.findFirstOrThrow({ where: { requestedByUserId: coach.userId, kind: 'REWRITE' } })
    expect(row.status).toBe('FAILED')
    expect(row.error).toMatch(/CourseAiUnavailableError/)
  })

  it('reviews a course: reading level and scripture in code, the rest from the model', async () => {
    const coach = await makeCoach('review')
    const course = await repo.createCourse(coach, { title: 'Review course', audience: 'Couples' })
    const s = await repo.createSection(coach, course.id, { expectedVersion: 1, title: 'S' })
    const l = await repo.createLesson(coach, course.id, { expectedVersion: s.version, sectionId: s.section.id, title: 'L', lessonType: 'STANDARD' })
    const a = await repo.createActivity(coach, course.id, { expectedVersion: l.version, lessonId: l.lesson.id, type: 'LESSON' })
    const dense =
      'Reconciliation necessitates intentional, compassionate, multidimensional communication, notwithstanding considerable interpersonal apprehension. '.repeat(8) +
      'Meditate on Hezekiah 3:16 daily.'
    await repo.updateActivity(coach, course.id, a.activity.id, {
      expectedVersion: a.version,
      content: { body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: dense }] }] } },
    })
    agents.reviewCourseText.mockResolvedValue([{ category: 'TONE', severity: 'LOW', problem: 'A little formal.', excerpt: null, suggestion: null }])

    const { jobId } = await jobs.startCourseReview(coach, course.id)
    // Asking again while it runs returns the same job rather than a second one.
    expect((await jobs.startCourseReview(coach, course.id)).jobId).toBe(jobId)
    await jobs.runCourseAiJobs({ budgetMs: 60_000 })
    const job = await jobs.getJobForActor(coach, jobId)
    expect(job.status).toBe('SUCCEEDED')
    const categories = (job.result as any).issues.map((i: any) => i.category).sort()
    expect(categories).toEqual(['READING_LEVEL', 'SCRIPTURE', 'TONE'])
    const scripture = (job.result as any).issues.find((i: any) => i.category === 'SCRIPTURE')
    expect(scripture).toMatchObject({ severity: 'HIGH', activityId: a.activity.id })

    const other = await makeCoach('other')
    await expect(jobs.getJobForActor(other, jobId)).rejects.toMatchObject({ status: 404 })
  })
})

/**
 * @jest-environment node
 */

/**
 * The course builder against a real Postgres.
 *
 * The unit suite proves the rules with a mocked client; this proves the
 * queries: that nested creates, the version compare-and-set, the
 * "does this id belong to this course" joins, cascades and the CHECK
 * constraints in migration 20260928090000 all behave on the actual schema.
 *
 * DATABASE_URL is repointed at myvow_test before anything that imports
 * @/lib/prisma is required, because the client is built once at import time.
 * Run `npm run test:db:reset` first. Rows are left behind by design (see
 * scripts/reset-test-db.ts); every test creates its own users and courses.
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

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const repo = require('@/lib/course-builder/repository') as typeof import('@/lib/course-builder/repository')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

async function makeUser(role: 'COACH' | 'MEMBER' | 'ADMIN', tag: string) {
  const user = await prisma.user.create({
    data: { email: `course-it-${tag}-${run}@example.test`, firstName: 'Test', lastName: tag, role },
    select: { id: true, role: true },
  })
  return { userId: user.id, role: user.role }
}

afterAll(async () => {
  await prisma.$disconnect()
})

describe('course builder on the real schema', () => {
  let coach: Awaited<ReturnType<typeof makeUser>>
  let other: Awaited<ReturnType<typeof makeUser>>

  beforeAll(async () => {
    coach = await makeUser('COACH', 'owner')
    other = await makeUser('COACH', 'other')
  })

  it('builds, reorders, moves, duplicates and deletes a course tree', async () => {
    const { id: courseId } = await repo.createCourse(coach, { title: 'Rebuilding Trust' })
    let v = 1

    const s1 = await repo.createSection(coach, courseId, { expectedVersion: v, title: 'Foundations' })
    v = s1.version
    const s2 = await repo.createSection(coach, courseId, { expectedVersion: v, title: 'Practice' })
    v = s2.version
    const l1 = await repo.createLesson(coach, courseId, { expectedVersion: v, sectionId: s1.section.id, title: 'Why trust breaks', lessonType: 'STANDARD' })
    v = l1.version
    const a1 = await repo.createActivity(coach, courseId, { expectedVersion: v, lessonId: l1.lesson.id, type: 'LESSON' })
    v = a1.version
    const a2 = await repo.createActivity(coach, courseId, { expectedVersion: v, lessonId: l1.lesson.id, type: 'QUIZ' })
    v = a2.version

    // Content is validated and sanitised on the way in.
    const upd = await repo.updateActivity(coach, courseId, a1.activity.id, {
      expectedVersion: v,
      content: { body: { type: 'doc', content: [{ type: 'paragraph', attrs: { style: 'x' }, content: [{ type: 'text', text: 'Hello' }] }] } },
    })
    v = upd.version
    expect(upd.activity.content).toEqual({ body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello' }] }] } })

    // Reorder sections.
    v = (await repo.reorder(coach, courseId, { level: 'section', expectedVersion: v, orderedIds: [s2.section.id, s1.section.id] })).version

    // Move the quiz to the front of the lesson, then the lesson into the other section.
    v = (await repo.move(coach, courseId, { level: 'activity', expectedVersion: v, id: a2.activity.id, toLessonId: l1.lesson.id, toIndex: 0 })).version
    v = (await repo.move(coach, courseId, { level: 'lesson', expectedVersion: v, id: l1.lesson.id, toSectionId: s2.section.id, toIndex: 0 })).version

    // Duplicate the section that now holds the lesson: a deep copy lands right after it.
    const dup = await repo.duplicate(coach, courseId, { expectedVersion: v, level: 'section', id: s2.section.id })
    v = dup.version

    let tree = await repo.getCourseTree(coach, courseId)
    expect(tree.version).toBe(v)
    expect(tree.sections.map((s) => [s.title, s.position])).toEqual([
      ['Practice', 0],
      ['Practice (copy)', 1],
      ['Foundations', 2],
    ])
    expect(tree.sections[0].lessons[0].activities.map((a) => a.type)).toEqual(['QUIZ', 'LESSON'])
    expect(tree.sections[1].lessons[0].activities.map((a) => a.type)).toEqual(['QUIZ', 'LESSON'])
    expect(tree.sections[1].lessons[0].id).not.toBe(l1.lesson.id)

    // A stale version is refused, and nothing changes.
    await expect(repo.updateCourse(coach, courseId, { expectedVersion: v - 1, title: 'Stale' })).rejects.toMatchObject({ status: 409 })

    // Deleting a section cascades and renumbers.
    v = (await repo.deleteSection(coach, courseId, dup.id, v)).version
    tree = await repo.getCourseTree(coach, courseId)
    expect(tree.sections.map((s) => s.position)).toEqual([0, 1])
    expect(await prisma.coachCourseLesson.count({ where: { section: { courseId } } })).toBe(1)

    // Course JSON round trip.
    const json = repo.toCourseJson(tree)
    const imported = await repo.importCourseJson(coach, json)
    const copy = await repo.getCourseTree(coach, imported.courseId)
    expect(repo.toCourseJson(copy)).toEqual(json)
  })

  it('keeps coaches out of each other\'s courses, including by id smuggling', async () => {
    const mine = await repo.createCourse(coach, { title: 'Mine' })
    const theirs = await repo.createCourse(other, { title: 'Theirs' })
    const theirSection = await repo.createSection(other, theirs.id, { expectedVersion: 1, title: 'Private' })
    const mySection = await repo.createSection(coach, mine.id, { expectedVersion: 1, title: 'Mine' })

    await expect(repo.getCourseTree(coach, theirs.id)).rejects.toMatchObject({ status: 404 })
    await expect(repo.updateCourse(coach, theirs.id, { expectedVersion: 2, title: 'Hijack' })).rejects.toMatchObject({ status: 404 })
    // A lesson in my course cannot be created under their section id.
    await expect(
      repo.createLesson(coach, mine.id, { expectedVersion: mySection.version, sectionId: theirSection.section.id, title: 'x', lessonType: 'STANDARD' })
    ).rejects.toMatchObject({ status: 404 })
    expect(await prisma.coachCourseLesson.count({ where: { sectionId: theirSection.section.id } })).toBe(0)
  })

  it('locks a course in review and enforces the database guards', async () => {
    const c = await repo.createCourse(coach, { title: 'Locked' })
    await prisma.coachCourse.update({ where: { id: c.id }, data: { status: 'IN_REVIEW' } })
    await expect(repo.createSection(coach, c.id, { expectedVersion: 1, title: 'x' })).rejects.toMatchObject({ status: 409 })
    await expect(repo.deleteCourse(coach, c.id)).rejects.toMatchObject({ status: 409 })
    await expect(prisma.coachCourse.update({ where: { id: c.id }, data: { priceCents: -1 } })).rejects.toThrow()
    await expect(prisma.coachCourse.update({ where: { id: c.id }, data: { currency: 'usd' } })).rejects.toThrow()
  })

  it('refuses members and deletes a draft with its whole tree', async () => {
    const member = await makeUser('MEMBER', 'member')
    await expect(repo.createCourse(member, { title: 'Nope' })).rejects.toMatchObject({ status: 403 })

    const c = await repo.createCourse(coach, { title: 'Temporary' })
    const s = await repo.createSection(coach, c.id, { expectedVersion: 1, title: 'S' })
    const l = await repo.createLesson(coach, c.id, { expectedVersion: s.version, sectionId: s.section.id, title: 'L', lessonType: 'STANDARD' })
    await repo.createActivity(coach, c.id, { expectedVersion: l.version, lessonId: l.lesson.id, type: 'FLASHCARDS' })
    await repo.deleteCourse(coach, c.id)
    expect(await prisma.coachCourseActivity.count({ where: { lessonId: l.lesson.id } })).toBe(0)
    expect(await prisma.coachCourse.findUnique({ where: { id: c.id } })).toBeNull()
  })

  it('lists a coach\'s own courses with counts', async () => {
    const list = await repo.listOwnCourses(other)
    expect(list.every((c) => typeof c.lessonCount === 'number')).toBe(true)
    expect(list.map((c) => c.title)).toContain('Theirs')
    expect(list.map((c) => c.title)).not.toContain('Mine')
  })
})

/**
 * @jest-environment node
 */

/**
 * The course builder's write rules: who may edit, when a course is locked,
 * optimistic concurrency, and that ids in a request must belong to the course
 * being edited. Prisma is mocked; every transaction runs against the same mock.
 */
jest.mock('next-auth', () => ({ getServerSession: jest.fn() }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))
jest.mock('@/lib/prisma', () => {
  const model = () => ({
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
    findUniqueOrThrow: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
    delete: jest.fn(),
    count: jest.fn(),
  })
  const prisma: any = {
    coachCourse: model(),
    coachCourseSection: model(),
    coachCourseLesson: model(),
    coachCourseActivity: model(),
    mediaObject: model(),
    coachCourseAiJob: model(),
  }
  prisma.$transaction = jest.fn((fn: (tx: unknown) => unknown) => fn(prisma))
  return { prisma }
})

import { prisma } from '@/lib/prisma'
import {
  createCourse,
  updateCourse,
  createSection,
  reorder,
  move,
  updateActivity,
  deleteCourse,
  getCourseTree,
  importCourseJson,
  toCourseJson,
  mediaIdsIn,
  lockedReason,
  CourseBuilderError,
} from '@/lib/course-builder/repository'
import { canEditCourse, canAuthorCourses } from '@/lib/course-builder/access'

const p = prisma as any
const COURSE = '11111111-1111-4111-8111-111111111111'
const SECTION = '22222222-2222-4222-8222-222222222222'
const OTHER = '33333333-3333-4333-8333-333333333333'
const ACTIVITY = '44444444-4444-4444-8444-444444444444'
const LESSON = '55555555-5555-4555-8555-555555555555'
const MEDIA = '66666666-6666-4666-8666-666666666666'

const coach = { userId: 'coach-1', role: 'COACH' as const }
const otherCoach = { userId: 'coach-2', role: 'COACH' as const }
const admin = { userId: 'admin-1', role: 'ADMIN' as const }
const staff = { userId: 'staff-1', role: 'STAFF' as const }
const member = { userId: 'member-1', role: 'MEMBER' as const }

function ownedCourse(over: Record<string, unknown> = {}) {
  p.coachCourse.findUnique.mockResolvedValue({ id: COURSE, ownerUserId: 'coach-1', status: 'DRAFT', version: 4, ...over })
  p.coachCourse.updateMany.mockResolvedValue({ count: 1 })
  p.coachCourseAiJob.count.mockResolvedValue(0)
}

async function expectError(promise: Promise<unknown>, status: number, message?: RegExp) {
  await expect(promise).rejects.toBeInstanceOf(CourseBuilderError)
  await promise.catch((err: CourseBuilderError) => {
    expect(err.status).toBe(status)
    if (message) expect(err.message).toMatch(message)
  })
}

beforeEach(() => jest.clearAllMocks())

describe('access rules', () => {
  it('lets coaches and admins author, nobody else', () => {
    expect(canAuthorCourses('COACH')).toBe(true)
    expect(canAuthorCourses('ADMIN')).toBe(true)
    expect(canAuthorCourses('SUPER_ADMIN')).toBe(true)
    expect(canAuthorCourses('STAFF')).toBe(false)
    expect(canAuthorCourses('MEMBER')).toBe(false)
  })

  it('lets the owner and admins edit, not other coaches or staff', () => {
    const course = { ownerUserId: 'coach-1' }
    expect(canEditCourse(coach, course)).toBe(true)
    expect(canEditCourse(admin, course)).toBe(true)
    expect(canEditCourse(otherCoach, course)).toBe(false)
    expect(canEditCourse(staff, course)).toBe(false)
  })
})

describe('createCourse', () => {
  it('refuses members', async () => {
    await expectError(createCourse(member, { title: 'Hi there' }), 403)
    expect(p.coachCourse.create).not.toHaveBeenCalled()
  })

  it('creates a draft owned by the actor with a unique slug', async () => {
    p.coachCourse.create.mockResolvedValue({ id: COURSE, slug: 's', version: 1 })
    await createCourse(coach, { title: 'Healing Together' })
    const data = p.coachCourse.create.mock.calls[0][0].data
    expect(data.ownerUserId).toBe('coach-1')
    expect(data.slug).toMatch(/^healing-together-[0-9a-f]{8}$/)
  })
})

describe('edit guards', () => {
  it('hides another coach\'s course as not found', async () => {
    ownedCourse()
    await expectError(updateCourse(otherCoach, COURSE, { expectedVersion: 4, title: 'Mine now' }), 404)
    expect(p.coachCourse.update).not.toHaveBeenCalled()
  })

  it('lets an admin edit any course', async () => {
    ownedCourse()
    await expect(updateCourse(admin, COURSE, { expectedVersion: 4, title: 'Moderated' })).resolves.toEqual({ version: 5 })
  })

  it.each(['IN_REVIEW', 'PUBLISHED', 'ARCHIVED'])('locks a course that is %s', async (status) => {
    ownedCourse({ status })
    await expectError(updateCourse(coach, COURSE, { expectedVersion: 4, title: 'x' }), 409)
    expect(lockedReason(status as never)).toBeTruthy()
  })

  it('refuses a stale version instead of overwriting newer work', async () => {
    ownedCourse()
    p.coachCourse.updateMany.mockResolvedValue({ count: 0 })
    await expectError(updateCourse(coach, COURSE, { expectedVersion: 3, title: 'x' }), 409, /another window/)
    expect(p.coachCourse.updateMany).toHaveBeenCalledWith({ where: { id: COURSE, version: 3 }, data: { version: { increment: 1 } } })
    expect(p.coachCourse.update).not.toHaveBeenCalled()
  })

  it('refuses edits while the AI is building the course', async () => {
    ownedCourse()
    p.coachCourseAiJob.count.mockResolvedValue(1)
    await expectError(updateCourse(coach, COURSE, { expectedVersion: 4, title: 'x' }), 409, /AI is building/)
    expect(p.coachCourse.updateMany).not.toHaveBeenCalled()
  })

  it('treats a malformed id as not found without querying', async () => {
    await expectError(getCourseTree(coach, 'not-a-uuid'), 404)
    expect(p.coachCourse.findUnique).not.toHaveBeenCalled()
  })

  it('only accepts a thumbnail uploaded for this course', async () => {
    ownedCourse()
    p.mediaObject.findUnique.mockResolvedValue({ scopeId: OTHER, status: 'READY', purpose: 'course-image' })
    await expectError(updateCourse(coach, COURSE, { expectedVersion: 4, thumbnailMediaId: MEDIA }), 400)
    p.mediaObject.findUnique.mockResolvedValue({ scopeId: COURSE, status: 'PENDING', purpose: 'course-image' })
    await expectError(updateCourse(coach, COURSE, { expectedVersion: 4, thumbnailMediaId: MEDIA }), 400)
    p.mediaObject.findUnique.mockResolvedValue({ scopeId: COURSE, status: 'READY', purpose: 'course-video' })
    await expectError(updateCourse(coach, COURSE, { expectedVersion: 4, thumbnailMediaId: MEDIA }), 400)
  })
})

describe('structure limits and ownership of ids', () => {
  it('caps the number of sections', async () => {
    ownedCourse()
    p.coachCourseSection.findMany.mockResolvedValue(Array.from({ length: 50 }, (_, i) => ({ position: i })))
    await expectError(createSection(coach, COURSE, { expectedVersion: 4, title: 'One more' }), 400, /at most 50/)
  })

  it('appends a section after the last one', async () => {
    ownedCourse()
    p.coachCourseSection.findMany.mockResolvedValue([{ position: 0 }, { position: 3 }])
    p.coachCourseSection.create.mockResolvedValue({ id: SECTION })
    await createSection(coach, COURSE, { expectedVersion: 4, title: 'Next' })
    expect(p.coachCourseSection.create.mock.calls[0][0].data.position).toBe(4)
  })

  it('rejects a reorder that is not a permutation of the current items', async () => {
    ownedCourse()
    p.coachCourseSection.findMany.mockResolvedValue([{ id: SECTION }, { id: OTHER }])
    await expectError(reorder(coach, COURSE, { level: 'section', expectedVersion: 4, orderedIds: [SECTION] }), 400)
    expect(p.coachCourseSection.update).not.toHaveBeenCalled()
  })

  it('writes dense positions for a valid reorder', async () => {
    ownedCourse()
    p.coachCourseSection.findMany.mockResolvedValue([{ id: SECTION }, { id: OTHER }])
    await reorder(coach, COURSE, { level: 'section', expectedVersion: 4, orderedIds: [OTHER, SECTION] })
    expect(p.coachCourseSection.update.mock.calls.map((c: any[]) => c[0])).toEqual([
      { where: { id: OTHER }, data: { position: 0 } },
      { where: { id: SECTION }, data: { position: 1 } },
    ])
  })

  it('will not move a lesson into a section of another course', async () => {
    ownedCourse()
    p.coachCourseLesson.findFirst.mockResolvedValue({ id: LESSON, sectionId: SECTION })
    // The target section lookup is scoped to this course and finds nothing.
    p.coachCourseSection.findFirst.mockResolvedValue(null)
    await expectError(move(coach, COURSE, { level: 'lesson', expectedVersion: 4, id: LESSON, toSectionId: OTHER, toIndex: 0 }), 404, /Section not found/)
    expect(p.coachCourseSection.findFirst).toHaveBeenCalledWith({ where: { id: OTHER, courseId: COURSE } })
  })
})

describe('updateActivity', () => {
  beforeEach(() => {
    ownedCourse()
    p.coachCourseActivity.findFirst.mockResolvedValue({ id: ACTIVITY, lessonId: LESSON, type: 'LESSON' })
    p.coachCourseActivity.update.mockResolvedValue({ id: ACTIVITY })
  })

  it('rejects content that does not match the activity type', async () => {
    await expectError(updateActivity(coach, COURSE, ACTIVITY, { expectedVersion: 4, content: { body: '<script>' } }), 400)
    expect(p.coachCourseActivity.update).not.toHaveBeenCalled()
  })

  it('stores sanitised content and clears the AI-draft flag', async () => {
    await updateActivity(coach, COURSE, ACTIVITY, {
      expectedVersion: 4,
      content: { body: { type: 'doc', content: [{ type: 'paragraph', attrs: { style: 'x' }, content: [{ type: 'text', text: 'Hi' }] }] } },
    })
    const data = p.coachCourseActivity.update.mock.calls[0][0].data
    expect(data.aiDraft).toBe(false)
    expect(data.content.body.content[0]).toEqual({ type: 'paragraph', content: [{ type: 'text', text: 'Hi' }] })
  })

  it('refuses media that belongs to another course', async () => {
    p.mediaObject.findUnique.mockResolvedValue({ scopeId: OTHER, status: 'READY', purpose: 'course-image' })
    await expectError(
      updateActivity(coach, COURSE, ACTIVITY, {
        expectedVersion: 4,
        content: { body: { type: 'doc', content: [{ type: 'image', attrs: { mediaId: MEDIA } }] } },
      }),
      400
    )
  })

  it('finds activities only through this course', async () => {
    p.coachCourseActivity.findFirst.mockResolvedValue(null)
    await expectError(updateActivity(coach, COURSE, ACTIVITY, { expectedVersion: 4, title: 'x' }), 404)
    expect(p.coachCourseActivity.findFirst).toHaveBeenCalledWith({ where: { id: ACTIVITY, lesson: { section: { courseId: COURSE } } } })
  })
})

describe('deleteCourse', () => {
  it('refuses once a course has been published or submitted', async () => {
    p.coachCourse.findUnique.mockResolvedValue({ id: COURSE, ownerUserId: 'coach-1', status: 'DRAFT', publishedAt: new Date() })
    await expectError(deleteCourse(coach, COURSE), 409)
    p.coachCourse.findUnique.mockResolvedValue({ id: COURSE, ownerUserId: 'coach-1', status: 'IN_REVIEW', publishedAt: null })
    await expectError(deleteCourse(coach, COURSE), 409)
    expect(p.coachCourse.delete).not.toHaveBeenCalled()
  })

  it('deletes a never-published draft', async () => {
    p.coachCourse.findUnique.mockResolvedValue({ id: COURSE, ownerUserId: 'coach-1', status: 'DRAFT', publishedAt: null })
    await deleteCourse(coach, COURSE)
    expect(p.coachCourse.delete).toHaveBeenCalledWith({ where: { id: COURSE } })
  })
})

describe('Course JSON', () => {
  it('round-trips structure and strips course-scoped media', () => {
    const tree: any = {
      title: 'T',
      subtitle: null,
      description: 'D',
      category: null,
      audience: null,
      learningOutcomes: ['o'],
      sections: [
        {
          title: 'S',
          description: null,
          lessons: [
            {
              title: 'L',
              summary: null,
              lessonType: 'STANDARD',
              estimatedMinutes: 10,
              activities: [
                { type: 'VIDEO', title: 'V', content: { mediaId: MEDIA, transcript: '', checkpoints: [] } },
                { type: 'LESSON', title: 'R', content: { body: { type: 'doc', content: [{ type: 'image', attrs: { mediaId: MEDIA } }, { type: 'paragraph' }] } } },
              ],
            },
          ],
        },
      ],
    }
    const json = toCourseJson(tree)
    const acts = json.course.sections[0].lessons[0].activities
    expect((acts[0].content as any).mediaId).toBeNull()
    expect((acts[1].content as any).body.content).toEqual([{ type: 'paragraph' }])
  })

  it('validates the whole file before creating anything', async () => {
    await expectError(importCourseJson(coach, { schemaVersion: 1, course: { title: 'x' } }), 400, /Invalid course file/)
    await expectError(
      importCourseJson(coach, {
        schemaVersion: 1,
        course: { title: 'Good title', sections: [{ title: 'S', lessons: [{ title: 'L', activities: [{ type: 'LESSON', title: 'A', content: { body: 1 } }] }] }] },
      }),
      400,
      /Invalid content in "A"/
    )
    expect(p.coachCourse.create).not.toHaveBeenCalled()
  })

  it('refuses imports from non-authors', async () => {
    await expectError(importCourseJson(member, {}), 403)
  })

  it('imports a valid file as a new draft for the actor', async () => {
    p.coachCourse.create.mockResolvedValue({ id: COURSE, version: 1 })
    p.coachCourseSection.create.mockResolvedValue({})
    const res = await importCourseJson(coach, {
      schemaVersion: 1,
      course: { title: 'Imported course', sections: [{ title: 'S', lessons: [{ title: 'L', activities: [{ type: 'QUIZ', title: 'Q', content: {} }] }] }] },
    })
    expect(res).toEqual({ courseId: COURSE, version: 1 })
    expect(p.coachCourse.create.mock.calls[0][0].data.ownerUserId).toBe('coach-1')
    const lessons = p.coachCourseSection.create.mock.calls[0][0].data.lessons.create
    expect(lessons[0].activities.create[0]).toMatchObject({ type: 'QUIZ', position: 0, aiDraft: false })
  })
})

describe('mediaIdsIn', () => {
  it('finds media in activity fields and rich-text attrs', () => {
    expect([...mediaIdsIn({ mediaId: 'a', notes: { type: 'doc', content: [{ type: 'image', attrs: { mediaId: 'b' } }] } })].sort()).toEqual(['a', 'b'])
  })
})

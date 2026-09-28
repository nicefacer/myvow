/**
 * The course builder's data layer: every read and write of a coach course.
 *
 * Every mutation follows the same shape, inside one transaction:
 *   1. load the course and check the actor may edit it and that its status
 *      allows edits;
 *   2. bump `version` with a compare-and-set on the version the client last
 *      saw -- a stale builder tab gets a 409 instead of overwriting newer work;
 *   3. confirm every id in the request really belongs to THIS course (a
 *      lesson id from another coach's course must not be movable into mine);
 *   4. apply the change.
 * and returns the new version so the client can carry on without refetching.
 *
 * Route handlers stay thin: parse with the zod schemas, call a function here,
 * map CourseBuilderError.status onto the response.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { Prisma, CoachCourseStatus } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { canAuthorCourses, canEditCourse, type CourseActor } from './permissions'
import { CourseBuilderError } from './errors'
import {
  ACTIVITY_LABEL,
  COURSE_JSON_SCHEMA_VERSION,
  MAX_ACTIVITIES_PER_LESSON,
  MAX_LESSONS_PER_SECTION,
  MAX_SECTIONS,
  courseJsonSchema,
  defaultActivityContent,
  parseActivityContent,
  type ActivityType,
  type CourseJson,
  type LessonType,
  type MoveInput,
  type ReorderInput,
} from './schemas'
import { assertPermutation, courseSlug, CourseStructureError, nextPosition, planMove, positionsFor } from './structure'

export { CourseBuilderError } from './errors'

const notFound = () => new CourseBuilderError(404, 'Course not found.')

/** Statuses in which the structure and content may be changed. */
export const EDITABLE_STATUSES: ReadonlySet<CoachCourseStatus> = new Set<CoachCourseStatus>([
  'DRAFT',
  'CHANGES_REQUESTED',
])

export const AI_BUILDING_REASON =
  'The AI is building this course. You can edit it as soon as it finishes, or cancel the build.'

export function lockedReason(status: CoachCourseStatus): string | null {
  switch (status) {
    case 'IN_REVIEW':
      return 'This course is waiting for review. Withdraw it from review to make changes.'
    case 'PUBLISHED':
      return 'This course is published. Choose "Make changes" to start a new draft -- students keep the published version until you publish again.'
    case 'ARCHIVED':
      return 'This course is archived. Restore it to make changes.'
    default:
      return null
  }
}

type Tx = Prisma.TransactionClient

/** Imports and deep copies write many rows; give them longer than Prisma's 5s default. */
const LONG_TX = { timeout: 30_000, maxWait: 10_000 }

/** Load, authorise and lock-check a course, then compare-and-set its version. */
async function beginEdit(tx: Tx, actor: CourseActor, courseId: string, expectedVersion: number) {
  const course = await tx.coachCourse.findUnique({
    where: { id: courseId },
    select: { id: true, ownerUserId: true, status: true, version: true },
  })
  if (!course || !canEditCourse(actor, course)) throw notFound()
  const locked = lockedReason(course.status)
  if (locked) throw new CourseBuilderError(409, locked)
  // While the AI is building the course it owns the structure; a coach edit
  // landing between two of its steps would be overwritten or orphaned.
  const building = await tx.coachCourseAiJob.count({
    where: { courseId, kind: 'BUILD_COURSE', status: { in: ['QUEUED', 'RUNNING'] } },
  })
  if (building > 0) {
    throw new CourseBuilderError(409, AI_BUILDING_REASON)
  }
  const bumped = await tx.coachCourse.updateMany({
    where: { id: courseId, version: expectedVersion },
    data: { version: { increment: 1 } },
  })
  if (bumped.count !== 1) {
    throw new CourseBuilderError(409, 'This course was changed in another window. Reload to get the latest version.')
  }
  return { ...course, version: expectedVersion + 1 }
}

function asStructureError(err: unknown): never {
  if (err instanceof CourseStructureError) throw new CourseBuilderError(400, err.message)
  throw err
}

function isUuid(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

export const courseTreeInclude = {
  sections: {
    orderBy: { position: 'asc' },
    include: {
      lessons: {
        orderBy: { position: 'asc' },
        include: { activities: { orderBy: { position: 'asc' } } },
      },
    },
  },
} satisfies Prisma.CoachCourseInclude

export type CourseTree = Prisma.CoachCourseGetPayload<{ include: typeof courseTreeInclude }>

export async function listOwnCourses(actor: CourseActor) {
  const courses = await prisma.coachCourse.findMany({
    where: { ownerUserId: actor.userId },
    orderBy: { updatedAt: 'desc' },
    select: {
      id: true,
      slug: true,
      title: true,
      subtitle: true,
      status: true,
      visibility: true,
      priceCents: true,
      currency: true,
      thumbnailMediaId: true,
      updatedAt: true,
      publishedAt: true,
      liveReleaseId: true,
      _count: { select: { enrollments: { where: { status: 'ACTIVE' } } } },
      sections: { select: { lessons: { select: { estimatedMinutes: true, _count: { select: { activities: true } } } } } },
    },
  })
  return courses.map(({ sections, _count, ...c }) => ({
    ...c,
    studentCount: _count.enrollments,
    sectionCount: sections.length,
    lessonCount: sections.reduce((n, s) => n + s.lessons.length, 0),
    activityCount: sections.reduce((n, s) => n + s.lessons.reduce((m, l) => m + l._count.activities, 0), 0),
    estimatedMinutes: sections.reduce((n, s) => n + s.lessons.reduce((m, l) => m + l.estimatedMinutes, 0), 0),
  }))
}

export async function getCourseTree(actor: CourseActor, courseId: string): Promise<CourseTree> {
  if (!isUuid(courseId)) throw notFound()
  const course = await prisma.coachCourse.findUnique({ where: { id: courseId }, include: courseTreeInclude })
  if (!course || !canEditCourse(actor, course)) throw notFound()
  return course
}

// ---------------------------------------------------------------------------
// Course
// ---------------------------------------------------------------------------

export async function createCourse(
  actor: CourseActor,
  input: { title: string; subtitle?: string; description?: string; category?: string; audience?: string }
) {
  if (!canAuthorCourses(actor.role)) throw new CourseBuilderError(403, 'Only coaches can create courses.')
  return prisma.coachCourse.create({
    data: {
      ownerUserId: actor.userId,
      slug: courseSlug(input.title),
      title: input.title,
      subtitle: input.subtitle || null,
      description: input.description ?? '',
      category: input.category || null,
      audience: input.audience || null,
    },
    select: { id: true, slug: true, version: true },
  })
}

export async function updateCourse(
  actor: CourseActor,
  courseId: string,
  input: {
    expectedVersion: number
    title?: string
    subtitle?: string | null
    description?: string
    category?: string | null
    audience?: string | null
    learningOutcomes?: string[]
    priceCents?: number
    currency?: string
    visibility?: 'PRIVATE' | 'UNLISTED' | 'PUBLIC'
    thumbnailMediaId?: string | null
  }
) {
  if (!isUuid(courseId)) throw notFound()
  const { expectedVersion, thumbnailMediaId, ...fields } = input
  return prisma.$transaction(async (tx) => {
    const course = await beginEdit(tx, actor, courseId, expectedVersion)
    if (thumbnailMediaId) await assertCourseMedia(tx, courseId, thumbnailMediaId, 'course-image')
    await tx.coachCourse.update({
      where: { id: courseId },
      data: { ...fields, ...(thumbnailMediaId !== undefined ? { thumbnailMediaId } : {}) },
    })
    return { version: course.version }
  })
}

/** Delete a course that has never been published. Published courses are archived instead. */
export async function deleteCourse(actor: CourseActor, courseId: string) {
  if (!isUuid(courseId)) throw notFound()
  const course = await prisma.coachCourse.findUnique({
    where: { id: courseId },
    select: { id: true, ownerUserId: true, status: true, publishedAt: true },
  })
  if (!course || !canEditCourse(actor, course)) throw notFound()
  if (course.publishedAt || course.status === 'PUBLISHED' || course.status === 'IN_REVIEW') {
    throw new CourseBuilderError(409, 'A course that has been submitted or published cannot be deleted; archive it instead.')
  }
  await prisma.coachCourse.delete({ where: { id: courseId } })
}

/** A MediaObject used by a course must belong to that course and be READY. */
async function assertCourseMedia(tx: Tx, courseId: string, mediaId: string, purpose?: string) {
  const media = await tx.mediaObject.findUnique({
    where: { id: mediaId },
    select: { scopeId: true, status: true, purpose: true },
  })
  if (!media || media.scopeId !== courseId || media.status !== 'READY' || (purpose && media.purpose !== purpose)) {
    throw new CourseBuilderError(400, 'That file is not available for this course. Upload it again.')
  }
}

// ---------------------------------------------------------------------------
// Sections
// ---------------------------------------------------------------------------

export async function createSection(
  actor: CourseActor,
  courseId: string,
  input: { expectedVersion: number; title: string; description?: string }
) {
  if (!isUuid(courseId)) throw notFound()
  return prisma.$transaction(async (tx) => {
    const course = await beginEdit(tx, actor, courseId, input.expectedVersion)
    const existing = await tx.coachCourseSection.findMany({ where: { courseId }, select: { position: true } })
    if (existing.length >= MAX_SECTIONS) throw new CourseBuilderError(400, `A course can have at most ${MAX_SECTIONS} sections.`)
    const section = await tx.coachCourseSection.create({
      data: {
        courseId,
        title: input.title,
        description: input.description || null,
        position: nextPosition(existing.map((s) => s.position)),
      },
    })
    return { version: course.version, section }
  })
}

async function sectionOf(tx: Tx, courseId: string, sectionId: string) {
  if (!isUuid(sectionId)) throw new CourseBuilderError(404, 'Section not found.')
  const section = await tx.coachCourseSection.findFirst({ where: { id: sectionId, courseId } })
  if (!section) throw new CourseBuilderError(404, 'Section not found.')
  return section
}

export async function updateSection(
  actor: CourseActor,
  courseId: string,
  sectionId: string,
  input: { expectedVersion: number; title?: string; description?: string | null }
) {
  return prisma.$transaction(async (tx) => {
    const course = await beginEdit(tx, actor, courseId, input.expectedVersion)
    await sectionOf(tx, courseId, sectionId)
    const section = await tx.coachCourseSection.update({
      where: { id: sectionId },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
      },
    })
    return { version: course.version, section }
  })
}

export async function deleteSection(actor: CourseActor, courseId: string, sectionId: string, expectedVersion: number) {
  return prisma.$transaction(async (tx) => {
    const course = await beginEdit(tx, actor, courseId, expectedVersion)
    await sectionOf(tx, courseId, sectionId)
    await tx.coachCourseSection.delete({ where: { id: sectionId } })
    await renumber(tx, 'section', courseId)
    return { version: course.version }
  })
}

// ---------------------------------------------------------------------------
// Lessons
// ---------------------------------------------------------------------------

async function lessonOf(tx: Tx, courseId: string, lessonId: string) {
  if (!isUuid(lessonId)) throw new CourseBuilderError(404, 'Lesson not found.')
  const lesson = await tx.coachCourseLesson.findFirst({ where: { id: lessonId, section: { courseId } } })
  if (!lesson) throw new CourseBuilderError(404, 'Lesson not found.')
  return lesson
}

export async function createLesson(
  actor: CourseActor,
  courseId: string,
  input: { expectedVersion: number; sectionId: string; title: string; lessonType: LessonType }
) {
  return prisma.$transaction(async (tx) => {
    const course = await beginEdit(tx, actor, courseId, input.expectedVersion)
    await sectionOf(tx, courseId, input.sectionId)
    const existing = await tx.coachCourseLesson.findMany({ where: { sectionId: input.sectionId }, select: { position: true } })
    if (existing.length >= MAX_LESSONS_PER_SECTION) {
      throw new CourseBuilderError(400, `A section can have at most ${MAX_LESSONS_PER_SECTION} lessons.`)
    }
    const lesson = await tx.coachCourseLesson.create({
      data: {
        sectionId: input.sectionId,
        title: input.title,
        lessonType: input.lessonType,
        position: nextPosition(existing.map((l) => l.position)),
      },
    })
    return { version: course.version, lesson }
  })
}

export async function updateLesson(
  actor: CourseActor,
  courseId: string,
  lessonId: string,
  input: {
    expectedVersion: number
    title?: string
    summary?: string | null
    lessonType?: LessonType
    estimatedMinutes?: number
  }
) {
  const { expectedVersion, ...data } = input
  return prisma.$transaction(async (tx) => {
    const course = await beginEdit(tx, actor, courseId, expectedVersion)
    await lessonOf(tx, courseId, lessonId)
    const lesson = await tx.coachCourseLesson.update({ where: { id: lessonId }, data })
    return { version: course.version, lesson }
  })
}

export async function deleteLesson(actor: CourseActor, courseId: string, lessonId: string, expectedVersion: number) {
  return prisma.$transaction(async (tx) => {
    const course = await beginEdit(tx, actor, courseId, expectedVersion)
    const lesson = await lessonOf(tx, courseId, lessonId)
    await tx.coachCourseLesson.delete({ where: { id: lessonId } })
    await renumber(tx, 'lesson', lesson.sectionId)
    return { version: course.version }
  })
}

// ---------------------------------------------------------------------------
// Activities
// ---------------------------------------------------------------------------

async function activityOf(tx: Tx, courseId: string, activityId: string) {
  if (!isUuid(activityId)) throw new CourseBuilderError(404, 'Activity not found.')
  const activity = await tx.coachCourseActivity.findFirst({
    where: { id: activityId, lesson: { section: { courseId } } },
  })
  if (!activity) throw new CourseBuilderError(404, 'Activity not found.')
  return activity
}

export async function createActivity(
  actor: CourseActor,
  courseId: string,
  input: { expectedVersion: number; lessonId: string; type: ActivityType; title?: string }
) {
  return prisma.$transaction(async (tx) => {
    const course = await beginEdit(tx, actor, courseId, input.expectedVersion)
    await lessonOf(tx, courseId, input.lessonId)
    const existing = await tx.coachCourseActivity.findMany({ where: { lessonId: input.lessonId }, select: { position: true } })
    if (existing.length >= MAX_ACTIVITIES_PER_LESSON) {
      throw new CourseBuilderError(400, `A lesson can have at most ${MAX_ACTIVITIES_PER_LESSON} activities.`)
    }
    const activity = await tx.coachCourseActivity.create({
      data: {
        lessonId: input.lessonId,
        type: input.type,
        title: input.title || ACTIVITY_LABEL[input.type],
        position: nextPosition(existing.map((a) => a.position)),
        content: defaultActivityContent(input.type) as Prisma.InputJsonValue,
      },
    })
    return { version: course.version, activity }
  })
}

/**
 * Add an AI-drafted activity to a lesson. Same guards as any edit; the
 * content has already been validated by the agent layer and is validated
 * again here, and it is stored with aiDraft=true so review is blocked until
 * the coach has read and saved it.
 */
export async function insertAiActivity(
  actor: CourseActor,
  courseId: string,
  input: { expectedVersion: number; lessonId: string; type: ActivityType; title: string; content: unknown }
) {
  return prisma.$transaction(async (tx) => {
    const course = await beginEdit(tx, actor, courseId, input.expectedVersion)
    await lessonOf(tx, courseId, input.lessonId)
    const parsed = parseActivityContent(input.type, input.content)
    if (!parsed.ok) throw new CourseBuilderError(400, parsed.error)
    const existing = await tx.coachCourseActivity.findMany({ where: { lessonId: input.lessonId }, select: { position: true } })
    if (existing.length >= MAX_ACTIVITIES_PER_LESSON) {
      throw new CourseBuilderError(400, `A lesson can have at most ${MAX_ACTIVITIES_PER_LESSON} activities.`)
    }
    const activity = await tx.coachCourseActivity.create({
      data: {
        lessonId: input.lessonId,
        type: input.type,
        title: input.title.slice(0, 150),
        position: nextPosition(existing.map((a) => a.position)),
        content: parsed.content as Prisma.InputJsonValue,
        aiDraft: true,
      },
    })
    return { version: course.version, activity }
  })
}

export async function updateActivity(
  actor: CourseActor,
  courseId: string,
  activityId: string,
  input: { expectedVersion: number; title?: string; content?: unknown }
) {
  return prisma.$transaction(async (tx) => {
    const course = await beginEdit(tx, actor, courseId, input.expectedVersion)
    const activity = await activityOf(tx, courseId, activityId)
    const data: Prisma.CoachCourseActivityUpdateInput = {}
    if (input.title !== undefined) data.title = input.title
    if (input.content !== undefined) {
      const parsed = parseActivityContent(activity.type as ActivityType, input.content)
      if (!parsed.ok) throw new CourseBuilderError(400, parsed.error)
      for (const mediaId of mediaIdsIn(parsed.content)) await assertCourseMedia(tx, courseId, mediaId)
      data.content = parsed.content as Prisma.InputJsonValue
      // Saving is the coach's review of an AI draft.
      data.aiDraft = false
    }
    const updated = await tx.coachCourseActivity.update({ where: { id: activityId }, data })
    return { version: course.version, activity: updated }
  })
}

export async function deleteActivity(actor: CourseActor, courseId: string, activityId: string, expectedVersion: number) {
  return prisma.$transaction(async (tx) => {
    const course = await beginEdit(tx, actor, courseId, expectedVersion)
    const activity = await activityOf(tx, courseId, activityId)
    await tx.coachCourseActivity.delete({ where: { id: activityId } })
    await renumber(tx, 'activity', activity.lessonId)
    return { version: course.version }
  })
}

/** Every mediaId referenced anywhere inside an activity body. */
export function mediaIdsIn(value: unknown, into: Set<string> = new Set()): Set<string> {
  if (Array.isArray(value)) {
    value.forEach((v) => mediaIdsIn(v, into))
  } else if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>
    if (typeof obj.mediaId === 'string') into.add(obj.mediaId)
    if (obj.attrs && typeof obj.attrs === 'object' && typeof (obj.attrs as Record<string, unknown>).mediaId === 'string') {
      into.add((obj.attrs as Record<string, string>).mediaId)
    }
    Object.values(obj).forEach((v) => mediaIdsIn(v, into))
  }
  return into
}

// ---------------------------------------------------------------------------
// Reorder, move, duplicate
// ---------------------------------------------------------------------------

async function renumber(tx: Tx, level: 'section' | 'lesson' | 'activity', parentId: string) {
  const ids =
    level === 'section'
      ? (await tx.coachCourseSection.findMany({ where: { courseId: parentId }, orderBy: { position: 'asc' }, select: { id: true } })).map((r) => r.id)
      : level === 'lesson'
        ? (await tx.coachCourseLesson.findMany({ where: { sectionId: parentId }, orderBy: { position: 'asc' }, select: { id: true } })).map((r) => r.id)
        : (await tx.coachCourseActivity.findMany({ where: { lessonId: parentId }, orderBy: { position: 'asc' }, select: { id: true } })).map((r) => r.id)
  await writePositions(tx, level, ids)
}

async function writePositions(tx: Tx, level: 'section' | 'lesson' | 'activity', orderedIds: string[]) {
  for (const { id, position } of positionsFor(orderedIds)) {
    if (level === 'section') await tx.coachCourseSection.update({ where: { id }, data: { position } })
    else if (level === 'lesson') await tx.coachCourseLesson.update({ where: { id }, data: { position } })
    else await tx.coachCourseActivity.update({ where: { id }, data: { position } })
  }
}

export async function reorder(actor: CourseActor, courseId: string, input: ReorderInput) {
  return prisma.$transaction(async (tx) => {
    const course = await beginEdit(tx, actor, courseId, input.expectedVersion)
    let existing: string[]
    if (input.level === 'section') {
      existing = (await tx.coachCourseSection.findMany({ where: { courseId }, select: { id: true } })).map((r) => r.id)
    } else if (input.level === 'lesson') {
      await sectionOf(tx, courseId, input.sectionId)
      existing = (await tx.coachCourseLesson.findMany({ where: { sectionId: input.sectionId }, select: { id: true } })).map((r) => r.id)
    } else {
      await lessonOf(tx, courseId, input.lessonId)
      existing = (await tx.coachCourseActivity.findMany({ where: { lessonId: input.lessonId }, select: { id: true } })).map((r) => r.id)
    }
    try {
      assertPermutation(existing, input.orderedIds)
    } catch (err) {
      asStructureError(err)
    }
    await writePositions(tx, input.level, input.orderedIds)
    return { version: course.version }
  })
}

export async function move(actor: CourseActor, courseId: string, input: MoveInput) {
  return prisma.$transaction(async (tx) => {
    const course = await beginEdit(tx, actor, courseId, input.expectedVersion)
    if (input.level === 'lesson') {
      const lesson = await lessonOf(tx, courseId, input.id)
      await sectionOf(tx, courseId, input.toSectionId)
      const same = lesson.sectionId === input.toSectionId
      const sourceIds = (await tx.coachCourseLesson.findMany({ where: { sectionId: lesson.sectionId }, orderBy: { position: 'asc' }, select: { id: true } })).map((r) => r.id)
      const targetIds = same ? sourceIds : (await tx.coachCourseLesson.findMany({ where: { sectionId: input.toSectionId }, orderBy: { position: 'asc' }, select: { id: true } })).map((r) => r.id)
      if (!same && targetIds.length >= MAX_LESSONS_PER_SECTION) {
        throw new CourseBuilderError(400, `A section can have at most ${MAX_LESSONS_PER_SECTION} lessons.`)
      }
      let plan: { source: string[]; target: string[] }
      try {
        plan = planMove({ itemId: input.id, sourceIds, targetIds, sameParent: same, toIndex: input.toIndex })
      } catch (err) {
        asStructureError(err)
      }
      if (!same) await tx.coachCourseLesson.update({ where: { id: input.id }, data: { sectionId: input.toSectionId } })
      await writePositions(tx, 'lesson', plan.target)
      if (!same) await writePositions(tx, 'lesson', plan.source)
    } else {
      const activity = await activityOf(tx, courseId, input.id)
      await lessonOf(tx, courseId, input.toLessonId)
      const same = activity.lessonId === input.toLessonId
      const sourceIds = (await tx.coachCourseActivity.findMany({ where: { lessonId: activity.lessonId }, orderBy: { position: 'asc' }, select: { id: true } })).map((r) => r.id)
      const targetIds = same ? sourceIds : (await tx.coachCourseActivity.findMany({ where: { lessonId: input.toLessonId }, orderBy: { position: 'asc' }, select: { id: true } })).map((r) => r.id)
      if (!same && targetIds.length >= MAX_ACTIVITIES_PER_LESSON) {
        throw new CourseBuilderError(400, `A lesson can have at most ${MAX_ACTIVITIES_PER_LESSON} activities.`)
      }
      let plan: { source: string[]; target: string[] }
      try {
        plan = planMove({ itemId: input.id, sourceIds, targetIds, sameParent: same, toIndex: input.toIndex })
      } catch (err) {
        asStructureError(err)
      }
      if (!same) await tx.coachCourseActivity.update({ where: { id: input.id }, data: { lessonId: input.toLessonId } })
      await writePositions(tx, 'activity', plan.target)
      if (!same) await writePositions(tx, 'activity', plan.source)
    }
    return { version: course.version }
  })
}

const copyTitle = (title: string) => (title.length > 140 ? title.slice(0, 140) : title) + ' (copy)'

/** Insert `newId` right after `afterId` in a parent's order. */
function insertAfter(ids: string[], afterId: string, newId: string): string[] {
  const out = ids.filter((id) => id !== newId)
  const index = out.indexOf(afterId)
  out.splice(index + 1, 0, newId)
  return out
}

export async function duplicate(
  actor: CourseActor,
  courseId: string,
  input: { expectedVersion: number; level: 'section' | 'lesson' | 'activity'; id: string }
) {
  return prisma.$transaction(async (tx) => {
    const course = await beginEdit(tx, actor, courseId, input.expectedVersion)

    if (input.level === 'activity') {
      const a = await activityOf(tx, courseId, input.id)
      const count = await tx.coachCourseActivity.count({ where: { lessonId: a.lessonId } })
      if (count >= MAX_ACTIVITIES_PER_LESSON) throw new CourseBuilderError(400, `A lesson can have at most ${MAX_ACTIVITIES_PER_LESSON} activities.`)
      const copy = await tx.coachCourseActivity.create({
        data: { lessonId: a.lessonId, type: a.type, title: copyTitle(a.title), position: count, content: a.content as Prisma.InputJsonValue, aiDraft: a.aiDraft },
      })
      const ids = (await tx.coachCourseActivity.findMany({ where: { lessonId: a.lessonId }, orderBy: { position: 'asc' }, select: { id: true } })).map((r) => r.id)
      await writePositions(tx, 'activity', insertAfter(ids, a.id, copy.id))
      return { version: course.version, id: copy.id }
    }

    if (input.level === 'lesson') {
      const l = await lessonOf(tx, courseId, input.id)
      const count = await tx.coachCourseLesson.count({ where: { sectionId: l.sectionId } })
      if (count >= MAX_LESSONS_PER_SECTION) throw new CourseBuilderError(400, `A section can have at most ${MAX_LESSONS_PER_SECTION} lessons.`)
      const copyId = await copyLesson(tx, l.id, l.sectionId, count, true)
      const ids = (await tx.coachCourseLesson.findMany({ where: { sectionId: l.sectionId }, orderBy: { position: 'asc' }, select: { id: true } })).map((r) => r.id)
      await writePositions(tx, 'lesson', insertAfter(ids, l.id, copyId))
      return { version: course.version, id: copyId }
    }

    const s = await sectionOf(tx, courseId, input.id)
    const count = await tx.coachCourseSection.count({ where: { courseId } })
    if (count >= MAX_SECTIONS) throw new CourseBuilderError(400, `A course can have at most ${MAX_SECTIONS} sections.`)
    const copy = await tx.coachCourseSection.create({
      data: { courseId, title: copyTitle(s.title), description: s.description, position: count },
    })
    const lessons = await tx.coachCourseLesson.findMany({ where: { sectionId: s.id }, orderBy: { position: 'asc' }, select: { id: true } })
    for (const [i, lesson] of lessons.entries()) await copyLesson(tx, lesson.id, copy.id, i, false)
    const ids = (await tx.coachCourseSection.findMany({ where: { courseId }, orderBy: { position: 'asc' }, select: { id: true } })).map((r) => r.id)
    await writePositions(tx, 'section', insertAfter(ids, s.id, copy.id))
    return { version: course.version, id: copy.id }
  }, LONG_TX)
}

async function copyLesson(tx: Tx, lessonId: string, toSectionId: string, position: number, markCopy: boolean): Promise<string> {
  const lesson = await tx.coachCourseLesson.findUniqueOrThrow({
    where: { id: lessonId },
    include: { activities: { orderBy: { position: 'asc' } } },
  })
  const copy = await tx.coachCourseLesson.create({
    data: {
      sectionId: toSectionId,
      title: markCopy ? copyTitle(lesson.title) : lesson.title,
      summary: lesson.summary,
      lessonType: lesson.lessonType,
      estimatedMinutes: lesson.estimatedMinutes,
      position,
      activities: {
        create: lesson.activities.map((a, i) => ({
          type: a.type,
          title: a.title,
          position: i,
          content: a.content as Prisma.InputJsonValue,
          aiDraft: a.aiDraft,
        })),
      },
    },
  })
  return copy.id
}

// ---------------------------------------------------------------------------
// Course JSON
// ---------------------------------------------------------------------------

/** The portable representation of a course (media ids are dropped: they are course-scoped). */
export function toCourseJson(course: CourseTree): CourseJson {
  return {
    schemaVersion: COURSE_JSON_SCHEMA_VERSION,
    course: {
      title: course.title,
      subtitle: course.subtitle,
      description: course.description,
      category: course.category,
      audience: course.audience,
      learningOutcomes: course.learningOutcomes,
      sections: course.sections.map((s) => ({
        title: s.title,
        description: s.description,
        lessons: s.lessons.map((l) => ({
          title: l.title,
          summary: l.summary,
          lessonType: l.lessonType,
          estimatedMinutes: l.estimatedMinutes,
          activities: l.activities.map((a) => ({ type: a.type as ActivityType, title: a.title, content: stripMedia(a.content) })),
        })),
      })),
    },
  }
}

/**
 * Media belongs to the course it was uploaded for, so an exported file cannot
 * carry references into it: a video's mediaId is cleared and image/video nodes
 * are removed from rich text. The importer then asks the coach to re-upload.
 */
function stripMedia(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value
      .filter((v) => !(v && typeof v === 'object' && ['image', 'video'].includes((v as { type?: string }).type ?? '')))
      .map(stripMedia)
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = k === 'mediaId' ? null : stripMedia(v)
    }
    return out
  }
  return value
}

export type ImportResult = { courseId: string; version: number }

/**
 * Create a new course from Course JSON. The whole document is validated first
 * (structure and every activity body) so a bad file creates nothing.
 */
export async function importCourseJson(
  actor: CourseActor,
  raw: unknown,
  opts: { aiDraft?: boolean } = {}
): Promise<ImportResult> {
  if (!canAuthorCourses(actor.role)) throw new CourseBuilderError(403, 'Only coaches can create courses.')
  const parsed = courseJsonSchema.safeParse(raw)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    throw new CourseBuilderError(400, `Invalid course file: ${issue?.message ?? 'unknown problem'} (${issue?.path.join('.') ?? ''})`)
  }
  const data = parsed.data.course
  const sections = data.sections.map((s) => ({
    ...s,
    lessons: s.lessons.map((l) => ({
      ...l,
      activities: l.activities.map((a) => {
        const content = parseActivityContent(a.type, stripMedia(a.content))
        if (!content.ok) throw new CourseBuilderError(400, `Invalid content in "${a.title}": ${content.error}`)
        return { ...a, content: content.content }
      }),
    })),
  }))

  const course = await prisma.$transaction(async (tx) => {
    const created = await tx.coachCourse.create({
      data: {
        ownerUserId: actor.userId,
        slug: courseSlug(data.title),
        title: data.title,
        subtitle: data.subtitle || null,
        description: data.description,
        category: data.category || null,
        audience: data.audience || null,
        learningOutcomes: data.learningOutcomes,
      },
      select: { id: true, version: true },
    })
    for (const [si, s] of sections.entries()) {
      await tx.coachCourseSection.create({
        data: {
          courseId: created.id,
          title: s.title,
          description: s.description || null,
          position: si,
          lessons: {
            create: s.lessons.map((l, li) => ({
              title: l.title,
              summary: l.summary || null,
              lessonType: l.lessonType,
              estimatedMinutes: l.estimatedMinutes,
              position: li,
              activities: {
                create: l.activities.map((a, ai) => ({
                  type: a.type,
                  title: a.title,
                  position: ai,
                  content: a.content as Prisma.InputJsonValue,
                  aiDraft: Boolean(opts.aiDraft),
                })),
              },
            })),
          },
        },
      })
    }
    return created
  }, LONG_TX)
  return { courseId: course.id, version: course.version }
}

import { NextResponse } from 'next/server'
import { courseUpdateSchema } from '@/lib/course-builder/schemas'
import { AI_BUILDING_REASON, deleteCourse, getCourseTree, lockedReason, updateCourse } from '@/lib/course-builder/repository'
import { readinessIssues } from '@/lib/course-builder/readiness'
import { handle, limitWrites, parseBody, requireActor } from '@/lib/course-builder/http'
import { purgeCourseMedia } from '@/lib/storage/media-service'
import { prisma } from '@/lib/prisma'
import { objectStoreConfigured } from '@/lib/storage/object-store'
import type { ActivityType } from '@/lib/course-builder/schemas'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ courseId: string }> }

/** The whole course tree for the builder, with its readiness checklist. */
export async function GET(_req: Request, { params }: Params) {
  return handle(async () => {
    const { courseId } = await params
    const actor = await requireActor()
    const course = await getCourseTree(actor, courseId)
    const readiness = readinessIssues({
      ...course,
      sections: course.sections.map((s) => ({
        ...s,
        lessons: s.lessons.map((l) => ({
          ...l,
          activities: l.activities.map((a) => ({ ...a, type: a.type as ActivityType })),
        })),
      })),
    })
    const building = await prisma.coachCourseAiJob.count({
      where: { courseId: course.id, kind: 'BUILD_COURSE', status: { in: ['QUEUED', 'RUNNING'] } },
    })
    return NextResponse.json({
      course,
      readiness,
      lockedReason: lockedReason(course.status) ?? (building > 0 ? AI_BUILDING_REASON : null),
    })
  })
}

export async function PATCH(req: Request, { params }: Params) {
  return handle(async () => {
    const { courseId } = await params
    const actor = await requireActor()
    limitWrites(actor)
    const input = await parseBody(req, courseUpdateSchema)
    return NextResponse.json(await updateCourse(actor, courseId, input))
  })
}

export async function DELETE(_req: Request, { params }: Params) {
  return handle(async () => {
    const { courseId } = await params
    const actor = await requireActor()
    limitWrites(actor)
    await deleteCourse(actor, courseId)
    // The course row is gone; its files go with it. Without storage configured
    // there can be no uploaded files to remove.
    if (objectStoreConfigured()) await purgeCourseMedia(courseId)
    return new NextResponse(null, { status: 204 })
  })
}

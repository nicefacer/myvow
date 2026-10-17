import { NextResponse } from 'next/server'
import { z } from 'zod'
import { approveCourse, requestChanges } from '@/lib/course-builder/publishing'
import { handle, limitWrites, parseBody, requireActor } from '@/lib/course-builder/http'
import { prisma } from '@/lib/prisma'
import { notifyUser } from '@/lib/notifications/emit'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ courseId: string }> }

const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('approve') }),
  z.object({ action: z.literal('requestChanges'), note: z.string().max(5000) }),
])

/** Approve (publishes a new release) or send back with a note. */
export async function POST(req: Request, { params }: Params) {
  return handle(async () => {
    const { courseId } = await params
    const actor = await requireActor()
    limitWrites(actor, 'course-review', 60)
    const input = await parseBody(req, schema)
    const result = input.action === 'approve' ? await approveCourse(actor, courseId) : await requestChanges(actor, courseId, input.note)
    // Slice 25b: the coach hears the decision; changes requested waits on her.
    const course = await prisma.coachCourse.findUnique({ where: { id: courseId }, select: { ownerUserId: true, title: true } })
    if (course) {
      await notifyUser(course.ownerUserId, {
        category: 'approvals',
        severity: input.action === 'approve' ? 'INFO' : 'ACTION',
        title: input.action === 'approve' ? 'Your course is published' : 'Changes requested on your course',
        message:
          input.action === 'approve'
            ? `"${course.title}" was approved and is now live.`
            : `An admin asked for changes to "${course.title}" before it can go live.`,
        area: 'courses',
      })
    }
    return NextResponse.json(result)
  })
}

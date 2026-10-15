import { NextResponse } from 'next/server'
import { z } from 'zod'
import { archive, restore, startEditing, submitForReview, unpublish, withdrawFromReview } from '@/lib/course-builder/publishing'
import { kickCourseAiJobs } from '@/lib/course-builder/ai-run'
import { handle, limitWrites, parseBody, requireActor } from '@/lib/course-builder/http'
import { notifyAdmins } from '@/lib/notifications/emit'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ courseId: string }> }

const schema = z.object({ action: z.enum(['submit', 'withdraw', 'startEditing', 'unpublish', 'archive', 'restore']) })

/** The coach's side of the publishing pipeline. */
export async function POST(req: Request, { params }: Params) {
  return handle(async () => {
    const { courseId } = await params
    const actor = await requireActor()
    limitWrites(actor, 'course-publishing', 30)
    const { action } = await parseBody(req, schema)
    switch (action) {
      case 'submit': {
        const result = await submitForReview(actor, courseId)
        // Start the AI validation that submission queued.
        kickCourseAiJobs()
        // Slice 25b: course review is an admin queue.
        await notifyAdmins(
          {
            severity: 'ACTION',
            title: 'Course submitted for review',
            message: 'A coach submitted a course for review.',
            link: '/admin/course-reviews',
          },
          { exclude: actor.userId }
        )
        return NextResponse.json(result)
      }
      case 'withdraw':
        return NextResponse.json(await withdrawFromReview(actor, courseId))
      case 'startEditing':
        return NextResponse.json(await startEditing(actor, courseId))
      case 'unpublish':
        return NextResponse.json(await unpublish(actor, courseId))
      case 'archive':
        return NextResponse.json(await archive(actor, courseId))
      case 'restore':
        return NextResponse.json(await restore(actor, courseId))
    }
  })
}

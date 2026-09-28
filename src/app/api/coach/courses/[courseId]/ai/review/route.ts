import { NextResponse } from 'next/server'
import { startCourseReview } from '@/lib/course-builder/ai-jobs'
import { kickCourseAiJobs } from '@/lib/course-builder/ai-run'
import { handle, limitWrites, requireActor } from '@/lib/course-builder/http'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ courseId: string }> }

/** Queue the Reviewer over the whole course: reading level, scripture, grammar, tone, safety, accuracy, consistency. */
export async function POST(_req: Request, { params }: Params) {
  return handle(async () => {
    const { courseId } = await params
    const actor = await requireActor()
    limitWrites(actor, 'course-ai', 20)
    const result = await startCourseReview(actor, courseId)
    kickCourseAiJobs()
    return NextResponse.json(result, { status: 202 })
  })
}

import { NextResponse } from 'next/server'
import { latestJobs } from '@/lib/course-builder/ai-jobs'
import { handle, requireActor } from '@/lib/course-builder/http'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ courseId: string }> }

/** The latest build and review for a course, for the builder's progress and findings panels. */
export async function GET(_req: Request, { params }: Params) {
  return handle(async () => {
    const { courseId } = await params
    const actor = await requireActor()
    return NextResponse.json(await latestJobs(actor, courseId), { headers: { 'Cache-Control': 'no-store' } })
  })
}

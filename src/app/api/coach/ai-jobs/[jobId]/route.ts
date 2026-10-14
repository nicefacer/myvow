import { NextResponse } from 'next/server'
import { cancelJob, getJobForActor } from '@/lib/course-builder/ai-jobs'
import { handle, limitWrites, requireActor } from '@/lib/course-builder/http'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ jobId: string }> }

export async function GET(_req: Request, { params }: Params) {
  return handle(async () => {
    const { jobId } = await params
    const actor = await requireActor()
    return NextResponse.json({ job: await getJobForActor(actor, jobId) }, { headers: { 'Cache-Control': 'no-store' } })
  })
}

/** Cancel a queued or running build or review. Steps already written stay. */
export async function DELETE(_req: Request, { params }: Params) {
  return handle(async () => {
    const { jobId } = await params
    const actor = await requireActor()
    limitWrites(actor)
    return NextResponse.json({ job: await cancelJob(actor, jobId) })
  })
}

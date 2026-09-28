import { NextResponse } from 'next/server'
import { completeActivity } from '@/lib/course-builder/learning'
import { handle, limitWrites, requireActor } from '@/lib/course-builder/http'

type Params = { params: Promise<{ courseId: string; activityId: string }> }

export async function POST(_req: Request, { params }: Params) {
  return handle(async () => {
    const { courseId, activityId } = await params
    const actor = await requireActor()
    limitWrites(actor, 'course-learning', 240)
    return NextResponse.json(await completeActivity(actor.userId, courseId, activityId))
  })
}

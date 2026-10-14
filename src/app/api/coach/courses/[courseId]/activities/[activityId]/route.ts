import { NextResponse } from 'next/server'
import { activityUpdateSchema } from '@/lib/course-builder/schemas'
import { deleteActivity, updateActivity } from '@/lib/course-builder/repository'
import { handle, limitWrites, parseBody, requireActor, versionFromQuery } from '@/lib/course-builder/http'

type Params = { params: Promise<{ courseId: string; activityId: string }> }

export async function PATCH(req: Request, { params }: Params) {
  return handle(async () => {
    const { courseId, activityId } = await params
    const actor = await requireActor()
    limitWrites(actor)
    const input = await parseBody(req, activityUpdateSchema)
    return NextResponse.json(await updateActivity(actor, courseId, activityId, input))
  })
}

export async function DELETE(req: Request, { params }: Params) {
  return handle(async () => {
    const { courseId, activityId } = await params
    const actor = await requireActor()
    limitWrites(actor)
    return NextResponse.json(await deleteActivity(actor, courseId, activityId, versionFromQuery(req)))
  })
}

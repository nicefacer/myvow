import { NextResponse } from 'next/server'
import { activityCreateSchema } from '@/lib/course-builder/schemas'
import { createActivity } from '@/lib/course-builder/repository'
import { handle, limitWrites, parseBody, requireActor } from '@/lib/course-builder/http'

type Params = { params: Promise<{ courseId: string }> }

export async function POST(req: Request, { params }: Params) {
  return handle(async () => {
    const { courseId } = await params
    const actor = await requireActor()
    limitWrites(actor)
    const input = await parseBody(req, activityCreateSchema)
    return NextResponse.json(await createActivity(actor, courseId, input), { status: 201 })
  })
}

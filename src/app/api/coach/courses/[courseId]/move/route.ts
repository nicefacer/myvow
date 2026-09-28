import { NextResponse } from 'next/server'
import { moveSchema } from '@/lib/course-builder/schemas'
import { move } from '@/lib/course-builder/repository'
import { handle, limitWrites, parseBody, requireActor } from '@/lib/course-builder/http'

type Params = { params: Promise<{ courseId: string }> }

/** Move a lesson to another section, or an activity to another lesson, at a given index. */
export async function POST(req: Request, { params }: Params) {
  return handle(async () => {
    const { courseId } = await params
    const actor = await requireActor()
    limitWrites(actor)
    const input = await parseBody(req, moveSchema)
    return NextResponse.json(await move(actor, courseId, input))
  })
}

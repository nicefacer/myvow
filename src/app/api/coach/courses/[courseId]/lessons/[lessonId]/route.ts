import { NextResponse } from 'next/server'
import { lessonUpdateSchema } from '@/lib/course-builder/schemas'
import { deleteLesson, updateLesson } from '@/lib/course-builder/repository'
import { handle, limitWrites, parseBody, requireActor, versionFromQuery } from '@/lib/course-builder/http'

type Params = { params: Promise<{ courseId: string; lessonId: string }> }

export async function PATCH(req: Request, { params }: Params) {
  return handle(async () => {
    const { courseId, lessonId } = await params
    const actor = await requireActor()
    limitWrites(actor)
    const input = await parseBody(req, lessonUpdateSchema)
    return NextResponse.json(await updateLesson(actor, courseId, lessonId, input))
  })
}

export async function DELETE(req: Request, { params }: Params) {
  return handle(async () => {
    const { courseId, lessonId } = await params
    const actor = await requireActor()
    limitWrites(actor)
    return NextResponse.json(await deleteLesson(actor, courseId, lessonId, versionFromQuery(req)))
  })
}

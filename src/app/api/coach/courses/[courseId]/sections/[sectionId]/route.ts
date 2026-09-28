import { NextResponse } from 'next/server'
import { sectionUpdateSchema } from '@/lib/course-builder/schemas'
import { deleteSection, updateSection } from '@/lib/course-builder/repository'
import { handle, limitWrites, parseBody, requireActor, versionFromQuery } from '@/lib/course-builder/http'

type Params = { params: Promise<{ courseId: string; sectionId: string }> }

export async function PATCH(req: Request, { params }: Params) {
  return handle(async () => {
    const { courseId, sectionId } = await params
    const actor = await requireActor()
    limitWrites(actor)
    const input = await parseBody(req, sectionUpdateSchema)
    return NextResponse.json(await updateSection(actor, courseId, sectionId, input))
  })
}

export async function DELETE(req: Request, { params }: Params) {
  return handle(async () => {
    const { courseId, sectionId } = await params
    const actor = await requireActor()
    limitWrites(actor)
    return NextResponse.json(await deleteSection(actor, courseId, sectionId, versionFromQuery(req)))
  })
}

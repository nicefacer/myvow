import { NextResponse } from 'next/server'
import { sectionCreateSchema } from '@/lib/course-builder/schemas'
import { createSection } from '@/lib/course-builder/repository'
import { handle, limitWrites, parseBody, requireActor } from '@/lib/course-builder/http'

type Params = { params: Promise<{ courseId: string }> }

export async function POST(req: Request, { params }: Params) {
  return handle(async () => {
    const { courseId } = await params
    const actor = await requireActor()
    limitWrites(actor)
    const input = await parseBody(req, sectionCreateSchema)
    return NextResponse.json(await createSection(actor, courseId, input), { status: 201 })
  })
}

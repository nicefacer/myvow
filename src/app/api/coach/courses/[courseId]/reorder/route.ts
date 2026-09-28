import { NextResponse } from 'next/server'
import { reorderSchema } from '@/lib/course-builder/schemas'
import { reorder } from '@/lib/course-builder/repository'
import { handle, limitWrites, parseBody, requireActor } from '@/lib/course-builder/http'

type Params = { params: Promise<{ courseId: string }> }

/** Reorder the sections of a course, the lessons of a section, or the activities of a lesson. */
export async function POST(req: Request, { params }: Params) {
  return handle(async () => {
    const { courseId } = await params
    const actor = await requireActor()
    limitWrites(actor)
    const input = await parseBody(req, reorderSchema)
    return NextResponse.json(await reorder(actor, courseId, input))
  })
}

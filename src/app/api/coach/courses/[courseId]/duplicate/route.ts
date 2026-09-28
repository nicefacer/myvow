import { NextResponse } from 'next/server'
import { z } from 'zod'
import { duplicate } from '@/lib/course-builder/repository'
import { handle, limitWrites, parseBody, requireActor } from '@/lib/course-builder/http'

type Params = { params: Promise<{ courseId: string }> }

const schema = z.object({
  expectedVersion: z.number().int().min(1),
  level: z.enum(['section', 'lesson', 'activity']),
  id: z.string().uuid(),
})

/** Deep-copy a section, lesson or activity, placing the copy right after the original. */
export async function POST(req: Request, { params }: Params) {
  return handle(async () => {
    const { courseId } = await params
    const actor = await requireActor()
    limitWrites(actor)
    const input = await parseBody(req, schema)
    return NextResponse.json(await duplicate(actor, courseId, input), { status: 201 })
  })
}

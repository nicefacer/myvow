import { NextResponse } from 'next/server'
import { z } from 'zod'
import { approveCourse, requestChanges } from '@/lib/course-builder/publishing'
import { handle, limitWrites, parseBody, requireActor } from '@/lib/course-builder/http'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ courseId: string }> }

const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('approve') }),
  z.object({ action: z.literal('requestChanges'), note: z.string().max(5000) }),
])

/** Approve (publishes a new release) or send back with a note. */
export async function POST(req: Request, { params }: Params) {
  return handle(async () => {
    const { courseId } = await params
    const actor = await requireActor()
    limitWrites(actor, 'course-review', 60)
    const input = await parseBody(req, schema)
    return NextResponse.json(input.action === 'approve' ? await approveCourse(actor, courseId) : await requestChanges(actor, courseId, input.note))
  })
}

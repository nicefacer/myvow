import { NextResponse } from 'next/server'
import { z } from 'zod'
import { checkCheckpoint } from '@/lib/course-builder/learning'
import { handle, limitWrites, parseBody, requireActor } from '@/lib/course-builder/http'

type Params = { params: Promise<{ courseId: string; activityId: string }> }

const schema = z.object({
  questionId: z.string().max(40),
  answer: z.object({ selected: z.array(z.number().int().min(0).max(7)).max(8).optional(), text: z.string().max(500).optional() }),
})

/** Check a video checkpoint answer. */
export async function POST(req: Request, { params }: Params) {
  return handle(async () => {
    const { courseId, activityId } = await params
    const actor = await requireActor()
    limitWrites(actor, 'course-quiz', 120)
    const input = await parseBody(req, schema)
    return NextResponse.json(await checkCheckpoint(actor.userId, courseId, activityId, input.questionId, input.answer))
  })
}

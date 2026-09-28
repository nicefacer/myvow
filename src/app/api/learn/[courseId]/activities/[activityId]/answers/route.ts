import { NextResponse } from 'next/server'
import { z } from 'zod'
import { saveWrittenAnswers, writtenAnswersSchema } from '@/lib/course-builder/learning'
import { handle, limitWrites, parseBody, requireActor } from '@/lib/course-builder/http'

type Params = { params: Promise<{ courseId: string; activityId: string }> }

const schema = z.object({ answers: writtenAnswersSchema, complete: z.boolean().default(false) })

/** Save (and optionally submit) reflection, journal, worksheet or assignment answers, sealed at rest. */
export async function PUT(req: Request, { params }: Params) {
  return handle(async () => {
    const { courseId, activityId } = await params
    const actor = await requireActor()
    limitWrites(actor, 'course-learning', 240)
    const input = await parseBody(req, schema)
    return NextResponse.json(await saveWrittenAnswers(actor.userId, courseId, activityId, input.answers, { complete: input.complete }))
  })
}

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { quizAnswersSchema, submitQuiz } from '@/lib/course-builder/learning'
import { handle, limitWrites, parseBody, requireActor } from '@/lib/course-builder/http'

type Params = { params: Promise<{ courseId: string; activityId: string }> }

/** Score a quiz on the server; solutions are returned only after answering. */
export async function POST(req: Request, { params }: Params) {
  return handle(async () => {
    const { courseId, activityId } = await params
    const actor = await requireActor()
    limitWrites(actor, 'course-quiz', 60)
    const { answers } = await parseBody(req, z.object({ answers: quizAnswersSchema }))
    return NextResponse.json(await submitQuiz(actor.userId, courseId, activityId, answers))
  })
}

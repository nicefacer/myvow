import { NextResponse } from 'next/server'
import { z } from 'zod'
import { generateActivity } from '@/lib/course-builder/ai-jobs'
import { GENERATABLE_TYPES } from '@/lib/course-builder/ai-schemas'
import { handle, limitWrites, parseBody, requireActor } from '@/lib/course-builder/http'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

type Params = { params: Promise<{ courseId: string }> }

const schema = z.object({
  expectedVersion: z.number().int().min(1),
  lessonId: z.string().uuid(),
  type: z.enum(['LESSON', ...GENERATABLE_TYPES]),
  wordsPerLesson: z.number().int().min(300).max(2500).optional(),
})

/**
 * Draft lesson content from the lesson's title and summary, or a quiz,
 * reflection, journal, worksheet, homework or flashcards from its content.
 */
export async function POST(req: Request, { params }: Params) {
  return handle(async () => {
    const { courseId } = await params
    const actor = await requireActor()
    limitWrites(actor, 'course-ai', 20)
    const input = await parseBody(req, schema)
    return NextResponse.json(await generateActivity(actor, courseId, input), { status: 201 })
  })
}

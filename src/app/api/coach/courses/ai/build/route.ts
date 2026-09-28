import { NextResponse } from 'next/server'
import { z } from 'zod'
import { startCourseBuild } from '@/lib/course-builder/ai-jobs'
import { GENERATABLE_TYPES } from '@/lib/course-builder/ai-schemas'
import { kickCourseAiJobs } from '@/lib/course-builder/ai-run'
import { handle, limitWrites, parseBody, requireActor } from '@/lib/course-builder/http'

export const dynamic = 'force-dynamic'

const schema = z.object({
  outline: z.unknown(),
  activityTypes: z.array(z.enum([...GENERATABLE_TYPES])).max(GENERATABLE_TYPES.length),
  wordsPerLesson: z.number().int().min(300).max(2500),
  audience: z.string().trim().max(60).optional().nullable(),
})

/** Queue a course build from the coach-approved outline and start its background runner. */
export async function POST(req: Request) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'course-ai', 20)
    const input = await parseBody(req, schema)
    const result = await startCourseBuild(actor, input.outline, {
      activityTypes: input.activityTypes,
      wordsPerLesson: input.wordsPerLesson,
      audience: input.audience,
    })
    kickCourseAiJobs()
    return NextResponse.json(result, { status: 201 })
  })
}
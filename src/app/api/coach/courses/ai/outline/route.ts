import { NextResponse } from 'next/server'
import { z } from 'zod'
import { generateOutline } from '@/lib/course-builder/ai-jobs'
import { OUTLINE_LIMITS } from '@/lib/course-builder/ai-schemas'
import { handle, limitWrites, parseBody, requireActor } from '@/lib/course-builder/http'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

const schema = z.object({
  prompt: z.string().trim().min(10, 'Describe the course in at least a sentence').max(2000),
  audience: z.string().trim().max(60).optional().nullable(),
  sectionCount: z.number().int().min(OUTLINE_LIMITS.minSections).max(OUTLINE_LIMITS.maxSections),
  lessonsPerSection: z.number().int().min(OUTLINE_LIMITS.minLessons).max(OUTLINE_LIMITS.maxLessonsPerSection),
})

/** Planner agent: a course request becomes an outline the coach can edit before anything is built. */
export async function POST(req: Request) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'course-ai', 20)
    const input = await parseBody(req, schema)
    return NextResponse.json({ outline: await generateOutline(actor, input) })
  })
}

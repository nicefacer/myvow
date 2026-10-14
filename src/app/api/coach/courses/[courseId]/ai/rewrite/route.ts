import { NextResponse } from 'next/server'
import { z } from 'zod'
import { rewrite } from '@/lib/course-builder/ai-jobs'
import { REWRITE_STYLES } from '@/lib/course-builder/ai-schemas'
import { handle, limitWrites, parseBody, requireActor } from '@/lib/course-builder/http'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

type Params = { params: Promise<{ courseId: string }> }

const schema = z.object({
  text: z.string().max(8000),
  style: z.enum(REWRITE_STYLES),
})

/** Rewrite a passage in a chosen voice. Returns text only; the editor decides where it goes. */
export async function POST(req: Request, { params }: Params) {
  return handle(async () => {
    const { courseId } = await params
    const actor = await requireActor()
    limitWrites(actor, 'course-ai', 20)
    const input = await parseBody(req, schema)
    return NextResponse.json({ text: await rewrite(actor, courseId, input) })
  })
}

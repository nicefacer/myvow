import { NextResponse } from 'next/server'
import { courseStudents } from '@/lib/course-builder/learning'
import { handle, requireActor } from '@/lib/course-builder/http'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ courseId: string }> }

/** Enrolled students, their progress, assignment submissions and course revenue. */
export async function GET(_req: Request, { params }: Params) {
  return handle(async () => {
    const { courseId } = await params
    const actor = await requireActor()
    return NextResponse.json(await courseStudents(actor, courseId), { headers: { 'Cache-Control': 'no-store' } })
  })
}

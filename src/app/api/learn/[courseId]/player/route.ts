import { NextResponse } from 'next/server'
import { studentCourse } from '@/lib/course-builder/learning'
import { handle, requireActor } from '@/lib/course-builder/http'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ courseId: string }> }

/** The enrolled student's course: release (without answer keys), progress and saved answers. */
export async function GET(_req: Request, { params }: Params) {
  return handle(async () => {
    const { courseId } = await params
    const actor = await requireActor()
    return NextResponse.json(await studentCourse(actor.userId, courseId), { headers: { 'Cache-Control': 'private, no-store' } })
  })
}

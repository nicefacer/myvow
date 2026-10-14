import { NextResponse } from 'next/server'
import { courseCreateSchema } from '@/lib/course-builder/schemas'
import { createCourse, listOwnCourses } from '@/lib/course-builder/repository'
import { handle, limitWrites, parseBody, requireActor } from '@/lib/course-builder/http'

export const dynamic = 'force-dynamic'

/** The signed-in coach's own courses, newest activity first. */
export async function GET() {
  return handle(async () => {
    const actor = await requireActor()
    return NextResponse.json({ courses: await listOwnCourses(actor) })
  })
}

/** Start a new draft course. */
export async function POST(req: Request) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'course-create', 20)
    const input = await parseBody(req, courseCreateSchema)
    const course = await createCourse(actor, input)
    return NextResponse.json({ course }, { status: 201 })
  })
}

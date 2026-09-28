import { NextResponse } from 'next/server'
import { listPublicCourses } from '@/lib/course-builder/learning'
import { handle } from '@/lib/course-builder/http'

export const dynamic = 'force-dynamic'

/** Listed coach courses with a live release. Public. */
export async function GET(req: Request) {
  return handle(async () => {
    const q = new URL(req.url).searchParams.get('q') ?? undefined
    return NextResponse.json({ courses: await listPublicCourses({ query: q }) })
  })
}

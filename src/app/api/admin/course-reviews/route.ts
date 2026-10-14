import { NextResponse } from 'next/server'
import { reviewQueue } from '@/lib/course-builder/publishing'
import { handle, requireActor } from '@/lib/course-builder/http'

export const dynamic = 'force-dynamic'

/** Courses waiting for review, oldest first. */
export async function GET() {
  return handle(async () => {
    const actor = await requireActor()
    return NextResponse.json({ courses: await reviewQueue(actor) }, { headers: { 'Cache-Control': 'no-store' } })
  })
}

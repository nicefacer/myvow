import { NextResponse } from 'next/server'
import { enroll } from '@/lib/course-builder/learning'
import { liveStripe } from '@/lib/course-builder/sales'
import { handle, limitWrites, requireActor } from '@/lib/course-builder/http'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ courseId: string }> }

/** Free courses enrol at once; paid courses return a Stripe Checkout URL. */
export async function POST(_req: Request, { params }: Params) {
  return handle(async () => {
    const { courseId } = await params
    const actor = await requireActor()
    limitWrites(actor, 'course-enroll', 20)
    return NextResponse.json(await enroll(actor, courseId, liveStripe))
  })
}

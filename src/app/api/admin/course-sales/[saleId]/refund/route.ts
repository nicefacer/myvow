import { NextResponse } from 'next/server'
import { liveStripe, refundSale } from '@/lib/course-builder/sales'
import { handle, limitWrites, requireActor } from '@/lib/course-builder/http'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ saleId: string }> }

/** Refund a course purchase in full, reversing the coach's transfer if it has been made. */
export async function POST(_req: Request, { params }: Params) {
  return handle(async () => {
    const { saleId } = await params
    const actor = await requireActor()
    limitWrites(actor, 'course-refund', 20)
    return NextResponse.json(await refundSale(actor, saleId, await liveStripe()))
  })
}

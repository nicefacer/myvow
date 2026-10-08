import { NextResponse } from 'next/server'
import { handle, requireActor, limitWrites } from '@/lib/coach/booking-http'
import { withdrawBookingRequest } from '@/lib/coach/booking'

export const dynamic = 'force-dynamic'

export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params
    const actor = await requireActor()
    limitWrites(actor, 'client-booking', 30)
    return NextResponse.json({ request: await withdrawBookingRequest(actor.userId, id) })
  })
}

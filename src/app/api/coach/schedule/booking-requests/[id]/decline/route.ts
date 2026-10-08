import { NextResponse } from 'next/server'
import { handle, requireCoach, limitWrites } from '@/lib/coach/booking-http'
import { declineBookingRequest } from '@/lib/coach/booking'

export const dynamic = 'force-dynamic'

export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params
    const actor = await requireCoach()
    limitWrites(actor, 'coach-schedule')
    return NextResponse.json({ request: await declineBookingRequest(actor.userId, id) })
  })
}

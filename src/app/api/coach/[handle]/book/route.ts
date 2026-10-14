/**
 * Slice 20b: a signed-in client requests one of a published coach's open slots.
 * The booking lib re-verifies openness under the coach's schedule lock; this
 * route adds the future-only guard the lib does not have.
 */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, requireActor, limitWrites, parseBody, HttpError } from '@/lib/coach/booking-http'
import { createBookingRequest } from '@/lib/coach/booking'

export const dynamic = 'force-dynamic'

const bodySchema = z.object({
  serviceId: z.string().trim().min(1).max(200),
  startAt: z.string().trim().min(1).max(40).pipe(z.coerce.date()),
  note: z.string().trim().max(1000).nullable().optional(),
  clientTimezone: z.string().trim().max(64).nullable().optional(),
})

export async function POST(req: Request, ctx: { params: Promise<{ handle: string }> }) {
  return handle(async () => {
    const { handle: coachHandle } = await ctx.params
    const actor = await requireActor()
    limitWrites(actor, 'coach-book', 20)
    const input = await parseBody(req, bodySchema)
    if (input.startAt.getTime() <= Date.now()) throw new HttpError(400, 'Choose a time in the future.')
    const created = await createBookingRequest({
      clientUserId: actor.userId,
      handle: coachHandle,
      serviceId: input.serviceId,
      startAt: input.startAt,
      note: input.note,
      clientTimezone: input.clientTimezone,
    })
    return NextResponse.json({ id: created.id }, { status: 201 })
  })
}

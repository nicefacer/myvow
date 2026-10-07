import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, requireCoach, limitWrites, parseBody } from '@/lib/coach/schedule-http'
import { updateAppointment } from '@/lib/coach/schedule'

export const dynamic = 'force-dynamic'

const patchSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  startAt: z.coerce.date().optional(),
  endAt: z.coerce.date().optional(),
  notes: z.string().trim().max(4000).nullable().optional(),
  meetingLink: z.string().trim().max(500).nullable().optional(),
  location: z.string().trim().max(300).nullable().optional(),
  status: z.enum(['SCHEDULED', 'CANCELLED', 'COMPLETED']).optional(),
})

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const actor = await requireCoach()
    limitWrites(actor, 'coach-schedule')
    const { id } = await ctx.params
    const patch = await parseBody(req, patchSchema)
    return NextResponse.json({ appointment: await updateAppointment(actor.userId, id, patch) })
  })
}

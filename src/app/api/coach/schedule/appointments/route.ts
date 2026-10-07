import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, requireCoach, limitWrites, parseBody, HttpError } from '@/lib/coach/schedule-http'
import { createAppointment, listAppointments } from '@/lib/coach/schedule'

export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  return handle(async () => {
    const actor = await requireCoach()
    const sp = new URL(req.url).searchParams
    const from = new Date(sp.get('from') ?? '')
    const to = new Date(sp.get('to') ?? '')
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
      throw new HttpError(400, 'from and to are required.')
    }
    return NextResponse.json({ appointments: await listAppointments(actor.userId, from, to) })
  })
}

const postSchema = z.object({
  clientUserId: z.string().trim().min(1).nullable().optional(),
  clientLabel: z.string().trim().max(120).nullable().optional(),
  title: z.string().trim().min(1).max(160),
  startAt: z.coerce.date(),
  endAt: z.coerce.date(),
  notes: z.string().trim().max(4000).nullable().optional(),
  meetingLink: z.string().trim().max(500).nullable().optional(),
  location: z.string().trim().max(300).nullable().optional(),
})

export async function POST(req: Request) {
  return handle(async () => {
    const actor = await requireCoach()
    limitWrites(actor, 'coach-schedule')
    const input = await parseBody(req, postSchema)
    return NextResponse.json(
      { appointment: await createAppointment(actor.userId, input) },
      { status: 201 }
    )
  })
}

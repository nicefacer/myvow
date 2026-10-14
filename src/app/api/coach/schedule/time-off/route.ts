import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, requireCoach, limitWrites, parseBody } from '@/lib/coach/schedule-http'
import { addTimeOff, listTimeOff } from '@/lib/coach/schedule'

export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  return handle(async () => {
    const actor = await requireCoach()
    const sp = new URL(req.url).searchParams
    const fromRaw = sp.get('from')
    const toRaw = sp.get('to')
    const from = fromRaw ? new Date(fromRaw) : undefined
    const to = toRaw ? new Date(toRaw) : undefined
    return NextResponse.json({ timeOff: await listTimeOff(actor.userId, from, to) })
  })
}

const postSchema = z.object({
  startAt: z.coerce.date(),
  endAt: z.coerce.date(),
  reason: z.string().trim().max(300).nullable().optional(),
})

export async function POST(req: Request) {
  return handle(async () => {
    const actor = await requireCoach()
    limitWrites(actor, 'coach-schedule')
    const input = await parseBody(req, postSchema)
    return NextResponse.json({ timeOff: await addTimeOff(actor.userId, input) }, { status: 201 })
  })
}

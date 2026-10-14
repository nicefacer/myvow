import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, requireCoach, limitWrites, parseBody } from '@/lib/coach/schedule-http'
import { getAvailability, replaceAvailability } from '@/lib/coach/schedule'

export const dynamic = 'force-dynamic'

export async function GET() {
  return handle(async () => {
    const actor = await requireCoach()
    return NextResponse.json({ availability: await getAvailability(actor.userId) })
  })
}

const putSchema = z.object({
  windows: z
    .array(
      z.object({
        dayOfWeek: z.number().int().min(0).max(6),
        startMinutes: z.number().int().min(0).max(1439),
        endMinutes: z.number().int().min(1).max(1440),
        timezone: z.string().trim().min(1).max(64).default('UTC'),
      })
    )
    .max(100),
})

export async function PUT(req: Request) {
  return handle(async () => {
    const actor = await requireCoach()
    limitWrites(actor, 'coach-schedule')
    const { windows } = await parseBody(req, putSchema)
    return NextResponse.json({ availability: await replaceAvailability(actor.userId, windows) })
  })
}

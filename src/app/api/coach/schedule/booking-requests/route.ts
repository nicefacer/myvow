import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, requireCoach, HttpError } from '@/lib/coach/booking-http'
import { listCoachBookingRequests } from '@/lib/coach/booking'

export const dynamic = 'force-dynamic'

const statusSchema = z.enum(['PENDING', 'CONFIRMED', 'DECLINED', 'WITHDRAWN'])

export async function GET(req: Request) {
  return handle(async () => {
    const actor = await requireCoach()
    const raw = new URL(req.url).searchParams.get('status')
    let status: z.infer<typeof statusSchema> | undefined
    if (raw) {
      const parsed = statusSchema.safeParse(raw)
      if (!parsed.success) throw new HttpError(400, 'Unknown status.')
      status = parsed.data
    }
    return NextResponse.json({ requests: await listCoachBookingRequests(actor.userId, status) })
  })
}

/**
 * Slice 20b: PUBLIC open-slot listing for a published coach's service. No auth;
 * exposes only slot start/end times, never any client identity.
 */
import { NextResponse } from 'next/server'
import { rateLimitIp } from '@/lib/security/client-ip'
import { prisma } from '@/lib/prisma'
import { rateLimit } from '@/lib/rate-limit'
import { openSlots } from '@/lib/coach/slots'
import { handle, HttpError } from '@/lib/coach/booking-http'

export const dynamic = 'force-dynamic'

const MAX_RANGE_MS = 60 * 86_400_000

export async function GET(req: Request, ctx: { params: Promise<{ handle: string }> }) {
  return handle(async () => {
    const { handle: coachHandle } = await ctx.params
    const ip = rateLimitIp(req.headers)
    const { success } = rateLimit({ key: `coach-slots:${ip}`, limit: 120, windowMs: 60_000 })
    if (!success) throw new HttpError(429, 'Slow down a moment.')

    const sp = new URL(req.url).searchParams
    const serviceId = sp.get('serviceId')?.trim() ?? ''
    const from = new Date(sp.get('from') ?? '')
    const requestedTo = new Date(sp.get('to') ?? '')
    if (!serviceId) throw new HttpError(400, 'serviceId is required.')
    if (Number.isNaN(from.getTime()) || Number.isNaN(requestedTo.getTime()) || requestedTo <= from) {
      throw new HttpError(400, 'A valid from and to range is required.')
    }
    const to = new Date(Math.min(requestedTo.getTime(), from.getTime() + MAX_RANGE_MS))

    const coach = await prisma.coachProfile.findFirst({
      where: { handle: coachHandle, isPublished: true },
      select: { userId: true },
    })
    if (!coach) throw new HttpError(404, 'Coach not found.')

    return NextResponse.json({ slots: await openSlots(coach.userId, serviceId, from, to) })
  })
}

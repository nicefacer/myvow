import { NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { currentTestimonialUserId } from '@/lib/testimonials/route-user'
import { scheduleSession } from '@/lib/testimonials/live-sessions'

// scheduledAt is optional (a host may go live ad hoc). When present it must be
// an ISO string / epoch-ms number (never null/boolean, which z.coerce.date()
// would turn into the epoch) and not in the past.
const bodySchema = z.object({
  coachProfileId: z.string().min(1).max(100).optional(),
  title: z.string().trim().max(160).optional(),
  scheduledAt: z
    .union([z.string().min(1), z.number()])
    .pipe(z.coerce.date())
    .refine((d) => d instanceof Date && d.getTime() > Date.now() - 60_000, 'scheduledAt must be in the future')
    .optional(),
  recordRequested: z.boolean().optional(),
})

/** POST schedules a live testimonial session hosted by the caller. */
export async function POST(req: Request) {
  const userId = await currentTestimonialUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = bodySchema.safeParse((await req.json().catch(() => null)) ?? {})
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 })
  }

  const result = await scheduleSession(userId, {
    coachProfileId: parsed.data.coachProfileId,
    title: parsed.data.title || null,
    scheduledAt: parsed.data.scheduledAt ?? null,
    recordRequested: parsed.data.recordRequested ?? false,
  })
  if (!result.ok) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json({ session: result.session }, { status: 201 })
}

/**
 * GET the caller's sessions: those they host, and the not-yet-ended sessions
 * they were invited to (minus any hosted by someone with a block in either
 * direction).
 */
export async function GET() {
  const userId = await currentTestimonialUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const blocks = await prisma.block.findMany({
    where: { OR: [{ blockerId: userId }, { blockedId: userId }] },
    select: { blockerId: true, blockedId: true },
  })
  const blockedHostIds = blocks.map((b) => (b.blockerId === userId ? b.blockedId : b.blockerId))

  const [hosted, invited] = await Promise.all([
    prisma.testimonialLiveSession.findMany({
      where: { hostUserId: userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    }),
    prisma.testimonialLiveSession.findMany({
      where: {
        invites: { some: { userId } },
        status: { not: 'ENDED' },
        hostUserId: { notIn: blockedHostIds },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    }),
  ])
  return NextResponse.json({ hosted, invited })
}

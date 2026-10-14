import { NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { requireFeature } from '@/lib/plans'
import { rateLimit } from '@/lib/rate-limit'
import { notify } from '@/lib/notifications/notify'
import { currentUserId } from '@/lib/prayer/route-user'

const bodySchema = z.object({ userId: z.string().min(1).max(100) })

/**
 * POST { userId } invites someone to the circle -- circle members only.
 * The response never reveals whether the target exists or is already a member.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const userId = await currentUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const gate = await requireFeature(userId, 'prayer_circles')
  if (!gate.ok) return NextResponse.json(gate, { status: gate.status })

  const membership = await prisma.prayerCircleMembership.findUnique({
    where: { circleId_userId: { circleId: id, userId } },
    select: { id: true },
  })
  if (!membership) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const rl = rateLimit({ key: `prayer-invite:${userId}`, limit: 20, windowMs: 60_000 })
  if (!rl.success) return NextResponse.json({ error: 'Too many requests' }, { status: 429 })

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'userId is required.' }, { status: 400 })
  const targetId = parsed.data.userId

  if (targetId !== userId) {
    const circle = await prisma.prayerCircle.findFirst({
      where: { id, isPublished: true },
      select: { name: true },
    })
    const target = await prisma.user.findUnique({ where: { id: targetId }, select: { id: true } })
    const alreadyMember = await prisma.prayerCircleMembership.findUnique({
      where: { circleId_userId: { circleId: id, userId: targetId } },
      select: { id: true },
    })
    if (circle && target && !alreadyMember) {
      await notify({
        userId: targetId,
        category: 'group',
        title: 'You are invited to a prayer circle',
        message: `You have been invited to join the prayer circle "${circle.name}".`,
        link: '/client/dashboard/prayer-circles',
      })
    }
  }
  return NextResponse.json({ ok: true })
}

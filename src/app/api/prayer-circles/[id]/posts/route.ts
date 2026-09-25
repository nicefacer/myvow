import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { requireFeature } from '@/lib/plans'

const bodySchema = z.object({ content: z.string().min(1).max(2000) })

/** POST a post into a circle's private feed -- members only, Miracle-gated. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const gate = await requireFeature(user.id, 'prayer_circles')
  if (!gate.ok) return NextResponse.json(gate, { status: gate.status })

  const membership = await prisma.prayerCircleMembership.findUnique({
    where: { circleId_userId: { circleId: id, userId: user.id } },
  })
  if (!membership) return NextResponse.json({ error: 'Join this circle first.' }, { status: 403 })

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'A prayer request cannot be empty.' }, { status: 400 })

  const post = await prisma.prayerCirclePost.create({
    data: { circleId: id, authorId: user.id, content: parsed.data.content },
    select: { id: true, createdAt: true },
  })

  return NextResponse.json({ post }, { status: 201 })
}

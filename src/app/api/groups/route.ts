import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { randomBytes } from 'crypto'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

const bodySchema = z.object({
  name: z.string().min(2).max(120),
  description: z.string().max(500).optional(),
})

function generateInviteCode(): string {
  return randomBytes(6).toString('base64url')
}

/**
 * GET /api/groups
 *   - default: the signed-in caller's own groups (member or owner).
 *   - ?listed=1: the public directory of promoted groups (Slice 2's
 *     PromotionRequest/boost flow, entityType GROUP) -- discovery only; an
 *     invite code is still required to actually join, since groups are
 *     private by default.
 */
export async function GET(req: NextRequest) {
  const listed = new URL(req.url).searchParams.get('listed') === '1'

  if (listed) {
    const groups = await prisma.group.findMany({
      where: { isListed: true },
      orderBy: [{ boostedUntil: 'desc' }, { createdAt: 'desc' }],
      select: { id: true, name: true, description: true, _count: { select: { memberships: true } } },
    })
    return NextResponse.json({ groups })
  }

  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const memberships = await prisma.groupMembership.findMany({
    where: { userId: user.id },
    include: { group: { select: { id: true, name: true, description: true, inviteCode: true, isListed: true, _count: { select: { memberships: true } } } } },
    orderBy: { joinedAt: 'desc' },
  })

  return NextResponse.json({
    groups: memberships.map((m) => ({ ...m.group, memberCount: m.group._count.memberships, role: m.role })),
  })
}

/** POST /api/groups -- any plan can create a group. The creator becomes OWNER. */
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 })
  }

  const group = await prisma.group.create({
    data: {
      name: parsed.data.name,
      description: parsed.data.description,
      createdByUserId: user.id,
      inviteCode: generateInviteCode(),
      memberships: { create: { userId: user.id, role: 'OWNER' } },
    },
  })

  return NextResponse.json({ group }, { status: 201 })
}

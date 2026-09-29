import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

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

/**
 * POST /api/groups -- Slice 15a: instant group creation is retired. Groups
 * are now created only via an approved leader application (see
 * POST /api/groups/applications and admin approval in Task 3). This still
 * requires auth (401 signed-out) so it fails closed like the rest of the
 * API, but never creates a group -- 409 directs the caller to apply.
 */
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  return NextResponse.json(
    { error: 'Groups now require an approved application', applyAt: '/api/groups/applications' },
    { status: 409 }
  )
}

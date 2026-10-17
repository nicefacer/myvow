import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { rateLimit } from '@/lib/rate-limit'
import { notifyMany } from '@/lib/notifications/notify'
import { ADMIN_ROLES, requireOversightUser } from '@/lib/groups/oversight'
import { OVERSIGHT_PATHS } from '@/lib/groups/oversight-routes'

const REASON_MAX = 500

/**
 * POST /api/oversight/groups/[id]/flag { reason } -- Slice 15c-2 Task 4.
 * An ambassador/coach (or admin) raises a group for admin review. This only
 * alerts admins; removal stays admin-only (15a). Ineligible callers get a 404.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireOversightUser()
  if (!user) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const rl = rateLimit({ key: `group-flag:${user.id}`, limit: 10, windowMs: 60_000 })
  if (!rl.success) return NextResponse.json({ error: 'Too many requests' }, { status: 429 })

  const { id } = await params
  const body = await req.json().catch(() => null)
  const reason = typeof body?.reason === 'string' ? body.reason.trim() : ''
  if (!reason) return NextResponse.json({ error: 'A reason is required' }, { status: 400 })
  if (reason.length > REASON_MAX) {
    return NextResponse.json({ error: `Reason must be ${REASON_MAX} characters or fewer` }, { status: 400 })
  }

  const group = await prisma.group.findFirst({ where: { id, isListed: true }, select: { id: true, name: true } })
  if (!group) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const admins = await prisma.user.findMany({
    where: { role: { in: [...ADMIN_ROLES] } },
    select: { id: true },
  })
  await notifyMany(
    admins.map((a) => a.id),
    {
      category: 'group',
      title: 'Group flagged for review',
      message: `"${group.name}" was flagged by a ${user.role.toLowerCase()}: ${reason}`,
      // Recipients are admins, so link straight into the admin dashboard view.
      link: OVERSIGHT_PATHS.ADMIN,
    },
  )
  return NextResponse.json({ ok: true })
}

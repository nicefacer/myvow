import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { getUserPlan } from '@/lib/plans'
import { notifyAdmins } from '@/lib/notifications/emit'

const bodySchema = z.object({
  subject: z.string().min(3).max(200),
  body: z.string().min(5).max(5000),
  category: z.string().max(60).optional(),
})

const STAFF_ROLES = ['STAFF', 'ADMIN', 'SUPER_ADMIN']

/**
 * GET /api/support/tickets
 *   - default: the signed-in caller's own tickets.
 *   - ?all=1: the full queue, staff/admin only.
 */
export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true, role: true },
  })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const all = new URL(req.url).searchParams.get('all') === '1'
  if (all && !STAFF_ROLES.includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const tickets = await prisma.supportTicket.findMany({
    where: all ? { status: { not: 'CLOSED' } } : { userId: user.id },
    orderBy: all ? [{ priority: 'desc' }, { createdAt: 'asc' }] : { createdAt: 'desc' },
    select: {
      id: true,
      subject: true,
      category: true,
      status: true,
      priority: true,
      createdAt: true,
      updatedAt: true,
      _count: { select: { messages: true } },
      ...(all
        ? {
            user: { select: { displayName: true, email: true } },
            claimedByUserId: true,
            claimedBy: { select: { displayName: true } },
          }
        : {}),
    },
  })

  return NextResponse.json({ tickets })
}

/** POST /api/support/tickets — any plan can open a ticket. */
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid request' },
      { status: 400 }
    )
  }

  // Priority defaults from plan: STANDER/MIRACLE get PRIORITY handling.
  // Never a hard-coded tier check -- goes through the plans.ts gating engine.
  const plan = await getUserPlan(user.id)
  const priority = plan === 'STANDER' || plan === 'MIRACLE' ? 'PRIORITY' : 'NORMAL'

  const ticket = await prisma.supportTicket.create({
    data: {
      userId: user.id,
      subject: parsed.data.subject,
      body: parsed.data.body,
      category: parsed.data.category,
      priority,
      messages: {
        create: { authorUserId: user.id, body: parsed.data.body, isStaff: false },
      },
    },
    select: { id: true, status: true, priority: true, createdAt: true },
  })

  // Slice 25b: support works the ticket queue. Subject and body stay out of the notice.
  await notifyAdmins(
    {
      severity: 'ACTION',
      title: ticket.priority === 'PRIORITY' ? 'New priority support ticket' : 'New support ticket',
      message: 'A support ticket was opened and is waiting for a reply.',
      link: '/staff/dashboard/support',
    },
    { staff: true, exclude: user.id }
  )
  return NextResponse.json({ ticket }, { status: 201 })
}

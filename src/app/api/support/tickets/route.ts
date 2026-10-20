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
  /**
   * What the ticket is about (plan task B3). Omitted means GENERAL, which is
   * every ticket this route has ever made.
   *
   * DISPUTE carries the claim it concerns, so staff reading the ticket can see
   * the money it is about. CONDUCT is a report about behaviour and routes to
   * moderation: it can cost somebody their account and it CANNOT change a
   * refund figure (amendment M3), which is why it is a kind of ticket rather
   * than a field on a claim.
   */
  kind: z.enum(['GENERAL', 'DISPUTE', 'CONDUCT']).optional(),
  disputeClaimId: z.string().uuid().optional(),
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
      kind: true,
      disputeClaimId: true,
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

  const kind = parsed.data.kind ?? 'GENERAL'
  // A claim id is only kept on a DISPUTE ticket, and only if this person is
  // actually a party to it: a ticket is not a way to find out what claims
  // exist, and a wrong link would put staff in the wrong thread.
  let disputeClaimId: string | null = null
  if (kind === 'DISPUTE' && parsed.data.disputeClaimId) {
    const claim = await prisma.disputeClaim.findUnique({
      where: { id: parsed.data.disputeClaimId },
      select: { id: true, escrow: { select: { subjectId: true, counselorId: true } } },
    })
    if (claim) {
      const [me, counselor] = await Promise.all([
        prisma.user.findUnique({ where: { id: user.id }, select: { subjectId: true } }),
        prisma.counselor.findUnique({ where: { id: claim.escrow.counselorId }, select: { userId: true } }),
      ])
      const isParty =
        counselor?.userId === user.id || (me?.subjectId != null && me.subjectId === claim.escrow.subjectId)
      if (isParty) disputeClaimId = claim.id
    }
  }

  const ticket = await prisma.supportTicket.create({
    data: {
      userId: user.id,
      subject: parsed.data.subject,
      body: parsed.data.body,
      category: parsed.data.category,
      kind,
      disputeClaimId,
      priority,
      messages: {
        create: { authorUserId: user.id, body: parsed.data.body, isStaff: false },
      },
    },
    select: { id: true, status: true, priority: true, kind: true, disputeClaimId: true, createdAt: true },
  })

  // Slice 25b: support works the ticket queue. Subject and body stay out of the notice.
  await notifyAdmins(
    {
      severity: 'ACTION',
      title:
        kind === 'CONDUCT'
          ? 'New conduct report'
          : kind === 'DISPUTE'
            ? 'New ticket about a dispute'
            : ticket.priority === 'PRIORITY'
              ? 'New priority support ticket'
              : 'New support ticket',
      message:
        kind === 'CONDUCT'
          ? 'Somebody has reported how another person behaved. It is decided on its own, by a person, and ' +
            'it cannot change any refund or payout.'
          : 'A support ticket was opened and is waiting for a reply.',
      link: '/staff/dashboard/support',
    },
    { staff: true, exclude: user.id }
  )
  return NextResponse.json({ ticket }, { status: 201 })
}

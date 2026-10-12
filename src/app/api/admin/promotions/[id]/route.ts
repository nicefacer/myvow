import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { notifyUser } from '@/lib/notifications/emit'

const bodySchema = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('APPROVE'), note: z.string().max(1000).optional() }),
  z.object({ decision: z.literal('CHANGES_REQUESTED'), note: z.string().min(5).max(1000) }),
  z.object({ decision: z.literal('REJECT'), note: z.string().min(5).max(1000) }),
])

/**
 * Staff approve / request-changes / reject a PENDING promotion inquiry.
 * APPROVE does not publish anything yet -- the submitter still has to choose
 * a fee tier and pay (POST /api/checkout {type:'promotion'}); the webhook
 * publishes and boosts the entity once that succeeds.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const staff = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true, role: true },
  })
  if (!staff || !['STAFF', 'ADMIN', 'SUPER_ADMIN'].includes(staff.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid request' },
      { status: 400 }
    )
  }

  const promotion = await prisma.promotionRequest.findUnique({ where: { id } })
  if (!promotion) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  // The decision's string value ('APPROVE') and the status it sets
  // ('APPROVED') deliberately differ -- an action verb vs. a resulting
  // state -- so this map is explicit rather than a same-string assignment.
  const nextStatus =
    parsed.data.decision === 'APPROVE'
      ? ('APPROVED' as const)
      : parsed.data.decision === 'CHANGES_REQUESTED'
        ? ('CHANGES_REQUESTED' as const)
        : ('REJECTED' as const)

  const updated = await prisma.promotionRequest.update({
    where: { id },
    data: { status: nextStatus, adminNote: parsed.data.note ?? null },
  })

  // A rejection also closes out the DRAFT entity so it never surfaces
  // anywhere. Changes-requested leaves it as-is for the member to edit and
  // resubmit (resubmission is out of scope for this slice's MVP).
  if (parsed.data.decision === 'REJECT') {
    if (promotion.entityType === 'EVENT') {
      await prisma.event.updateMany({ where: { id: promotion.entityId }, data: { status: 'CANCELLED' } })
    } else if (promotion.entityType === 'PROGRAM') {
      await prisma.programListing.updateMany({ where: { id: promotion.entityId }, data: { status: 'REJECTED' } })
    }
  }

  // Slice 25b: the submitter hears the decision. CHANGES_REQUESTED waits on them.
  const title = (promotion.details as { title?: string } | null)?.title ?? 'your listing'
  const area = promotion.entityType === 'EVENT' ? 'events' : promotion.entityType === 'PROGRAM' ? 'programs' : 'notifications'
  await notifyUser(promotion.userId, {
    category: 'approvals',
    severity: nextStatus === 'REJECTED' ? 'INFO' : 'ACTION',
    title:
      nextStatus === 'APPROVED'
        ? 'Your listing was approved'
        : nextStatus === 'CHANGES_REQUESTED'
          ? 'Changes requested on your listing'
          : 'Your listing was not approved',
    message:
      nextStatus === 'APPROVED'
        ? `"${title}" was approved. Complete the next step to put it live.`
        : nextStatus === 'CHANGES_REQUESTED'
          ? `An admin asked for changes to "${title}".`
          : `"${title}" was not approved.`,
    area,
  })
  return NextResponse.json({ promotion: updated })
}

import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { notifyUser } from '@/lib/notifications/emit'
import { EMAIL_LIMITS, emailRateLimit } from '@/lib/security/email-rate-limit'
import { isPaidListing, publishListing } from '@/lib/listings/listings'
import { statusAfterApproval } from '@/lib/listings/input'

const bodySchema = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('APPROVE'), note: z.string().max(1000).optional() }),
  z.object({ decision: z.literal('CHANGES_REQUESTED'), note: z.string().min(5).max(1000) }),
  z.object({ decision: z.literal('REJECT'), note: z.string().min(5).max(1000) }),
])

/**
 * Staff approve / request-changes / reject a PENDING promotion inquiry.
 *
 * Slice 25c: APPROVE puts a FREE event/program live at once. A PAID one (and
 * a group listing) becomes APPROVED and goes live when its fee is paid
 * (POST /api/checkout {type:'listing'} for events/programs); the webhook
 * publishes it.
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

  // Each decision emails the person who submitted the promotion (notifyUser below).
  const limited = emailRateLimit('admin-promotion-decision', staff.id, EMAIL_LIMITS.staffDecision)
  if (limited) return limited

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid request' },
      { status: 400 }
    )
  }

  const promotion = await prisma.promotionRequest.findUnique({ where: { id } })
  if (!promotion) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  // Only a request waiting for review can be decided: re-deciding a LIVE or
  // paid listing would silently take it down or re-open its fee.
  if (promotion.status !== 'PENDING') {
    return NextResponse.json({ error: 'This request has already been decided.' }, { status: 409 })
  }

  const isListing = promotion.entityType === 'EVENT' || promotion.entityType === 'PROGRAM'
  // Slice 25c: a FREE event/program goes live on approval; a PAID one waits
  // for its listing fee. Groups keep their Slice 4 pay-to-list flow.
  const paid = isListing ? await isPaidListing(promotion.entityType, promotion.entityId) : true

  // The decision's string value ('APPROVE') and the status it sets
  // ('APPROVED') deliberately differ -- an action verb vs. a resulting
  // state -- so this map is explicit rather than a same-string assignment.
  const nextStatus =
    parsed.data.decision === 'APPROVE'
      ? statusAfterApproval(paid)
      : parsed.data.decision === 'CHANGES_REQUESTED'
        ? ('CHANGES_REQUESTED' as const)
        : ('REJECTED' as const)

  if (nextStatus === 'LIVE') {
    const published = await publishListing(promotion.id, ['PENDING'], { adminNote: parsed.data.note ?? null })
    if (!published) return NextResponse.json({ error: 'This request has already been decided.' }, { status: 409 })
  } else {
    const claimed = await prisma.promotionRequest.updateMany({
      where: { id, status: 'PENDING' },
      data: { status: nextStatus, adminNote: parsed.data.note ?? null },
    })
    if (claimed.count === 0) return NextResponse.json({ error: 'This request has already been decided.' }, { status: 409 })
  }
  const updated = await prisma.promotionRequest.findUniqueOrThrow({ where: { id } })

  // A rejection also closes out the DRAFT entity so it never surfaces
  // anywhere. Changes-requested leaves it for the member to edit and resubmit
  // (PATCH /api/promotions/[id], Slice 25c).
  if (parsed.data.decision === 'REJECT') {
    if (promotion.entityType === 'EVENT') {
      await prisma.event.updateMany({ where: { id: promotion.entityId }, data: { status: 'CANCELLED' } })
    } else if (promotion.entityType === 'PROGRAM') {
      await prisma.programListing.updateMany({ where: { id: promotion.entityId }, data: { status: 'REJECTED' } })
    }
  }

  // Slice 25b: the submitter hears the decision. Anything that waits on them
  // (a fee to pay, changes to make) is an ACTION.
  const title = (promotion.details as { title?: string } | null)?.title ?? 'your listing'
  const area = promotion.entityType === 'EVENT' ? 'events' : promotion.entityType === 'PROGRAM' ? 'programs' : 'notifications'
  await notifyUser(promotion.userId, {
    category: 'approvals',
    severity: nextStatus === 'APPROVED' || nextStatus === 'CHANGES_REQUESTED' ? 'ACTION' : 'INFO',
    title:
      nextStatus === 'LIVE'
        ? 'Your listing is live'
        : nextStatus === 'APPROVED'
          ? 'Your listing was approved'
          : nextStatus === 'CHANGES_REQUESTED'
            ? 'Changes requested on your listing'
            : 'Your listing was not approved',
    message:
      nextStatus === 'LIVE'
        ? `"${title}" was approved and is now listed on MyVow.`
        : nextStatus === 'APPROVED'
          ? isListing
            ? `"${title}" was approved. Pay the listing fee to put it live.`
            : `"${title}" was approved. Complete payment to put it live.`
          : nextStatus === 'CHANGES_REQUESTED'
            ? `An admin asked for changes to "${title}".`
            : `"${title}" was not approved.`,
    area,
  })
  return NextResponse.json({ promotion: updated })
}

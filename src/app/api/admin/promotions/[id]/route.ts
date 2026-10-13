import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { notify } from '@/lib/notifications/notify'

const bodySchema = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('APPROVE'), note: z.string().max(1000).optional() }),
  z.object({ decision: z.literal('CHANGES_REQUESTED'), note: z.string().min(5).max(1000) }),
  z.object({ decision: z.literal('REJECT'), note: z.string().min(5).max(1000) }),
])

/**
 * Staff approve / request-changes / reject a PENDING promotion inquiry.
 *
 * APPROVE branches on whether the listing is FREE, which is the owner's rule:
 * submitting is free for a free listing and paid for a paid one.
 *
 * - A FREE listing is published here and the request goes straight to LIVE.
 *   There is no fee to collect, so sending the submitter to a checkout for
 *   nothing would be a step that exists only to be skipped.
 * - A PAID listing is left APPROVED. The submitter chooses a fee tier and pays
 *   (POST /api/checkout {type:'promotion'}), and the Stripe webhook publishes
 *   and boosts it. Review before payment, deliberately: charging for a listing
 *   that is then rejected is the worst available ordering.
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

  // A free listing has nothing to charge for, so approval is the last gate.
  let published = false
  if (parsed.data.decision === 'APPROVE') {
    published = await publishIfFree(promotion.entityType, promotion.entityId)
    if (published) {
      await prisma.promotionRequest.update({ where: { id }, data: { status: 'LIVE' } })
    }
  }

  await tellSubmitter(promotion.userId, parsed.data.decision, published, promotion.entityType)

  return NextResponse.json({
    promotion: published ? { ...updated, status: 'LIVE' as const } : updated,
    published,
  })
}

/**
 * Publishes an approved listing when it is free. Returns whether it did.
 *
 * Reads `isFree` off the entity rather than trusting anything on the request:
 * the request's `details` blob is what the submitter typed, and a listing's
 * price is not theirs to assert at review time.
 *
 * Deliberately NOT boosted. A paid listing's fee tier buys placement as well
 * as admission; a free listing gets admission only, or the fee would buy
 * nothing anybody could see.
 */
async function publishIfFree(entityType: string, entityId: string): Promise<boolean> {
  if (entityType === 'EVENT') {
    const event = await prisma.event.findUnique({
      where: { id: entityId },
      select: { isFree: true },
    })
    if (!event?.isFree) return false
    await prisma.event.update({ where: { id: entityId }, data: { status: 'PUBLISHED' } })
    return true
  }
  if (entityType === 'PROGRAM') {
    const listing = await prisma.programListing.findUnique({
      where: { id: entityId },
      select: { isFree: true },
    })
    if (!listing?.isFree) return false
    await prisma.programListing.update({ where: { id: entityId }, data: { status: 'PUBLISHED' } })
    return true
  }
  // A GROUP is promoted, not created by promoting, and its fee is what makes
  // it discoverable at all -- there is no free path to skip.
  return false
}

/**
 * Tells the submitter what happened. Best-effort: a failed notification must
 * not roll back a recorded decision.
 *
 * Until Slice 23 nothing told them at all -- a decision landed on the record
 * and the submitter had to keep checking the page to find out.
 */
async function tellSubmitter(
  userId: string,
  decision: 'APPROVE' | 'CHANGES_REQUESTED' | 'REJECT',
  published: boolean,
  entityType: string
): Promise<void> {
  const where = entityType === 'EVENT' ? 'events' : 'programs'
  const link = `/coach/provider-dashboard/${where}`

  const message =
    decision === 'REJECT'
      ? 'Your listing was not accepted. Open the page to see the reason. Nothing was charged.'
      : decision === 'CHANGES_REQUESTED'
        ? 'A reviewer has asked for some edits before your listing can go live.'
        : published
          ? 'Your listing was approved and is live. It was free, so there is nothing to pay.'
          : 'Your listing was approved. Choose a listing option to publish it.'

  try {
    await notify({
      userId,
      category: 'store',
      title:
        decision === 'APPROVE'
          ? published
            ? 'Your listing is live'
            : 'Your listing was approved'
          : decision === 'CHANGES_REQUESTED'
            ? 'Changes requested on your listing'
            : 'Your listing was not accepted',
      message,
      link,
    })
  } catch {
    console.warn('[promotions] submitter notification failed')
  }
}

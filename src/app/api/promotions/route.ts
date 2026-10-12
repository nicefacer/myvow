import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { moderatePromotionRequest } from '@/lib/ai/agents'
import { slugify } from '@/lib/utils'
import { notifyAdmins } from '@/lib/notifications/emit'

const bodySchema = z.object({
  entityType: z.enum(['EVENT', 'PROGRAM', 'GROUP']),
  title: z.string().min(3).max(200),
  description: z.string().min(10).max(5000),
  category: z.string().max(80).optional(),
  // Event-only fields; ignored for PROGRAM/GROUP.
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  location: z.string().optional(),
  // Program-only fields; ignored for EVENT/GROUP.
  website: z.string().url().optional(),
  contactInfo: z.string().max(300).optional(),
  // Group-only: the caller's own EXISTING group (Groups are not created by
  // promoting them, unlike Event/ProgramListing -- see PromotionEntityType).
  groupId: z.string().optional(),
})

/**
 * GET /api/promotions?mine=1 — the signed-in caller's own promotion
 * inquiries (event or program), newest first.
 */
export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const mine = new URL(req.url).searchParams.get('mine') === '1'
  if (!mine) return NextResponse.json({ error: 'Only ?mine=1 is supported' }, { status: 400 })

  const promotions = await prisma.promotionRequest.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: 'desc' },
  })
  return NextResponse.json({ promotions })
}

/**
 * POST /api/promotions — "Promote my event/program". Creates the underlying
 * DRAFT Event or ProgramListing owned by the submitter, plus the
 * PromotionRequest that is the approval/fee spine for it. The moderation
 * agent only leaves an advisory flag for the admin queue; it never blocks
 * submission.
 */
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid request' },
      { status: 400 }
    )
  }
  const data = parsed.data

  const moderation = await moderatePromotionRequest({ title: data.title, details: data.description })

  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const slug = `${slugify(data.title)}-${suffix}`

  let entityId: string
  if (data.entityType === 'GROUP') {
    if (!data.groupId) return NextResponse.json({ error: 'groupId is required for a group' }, { status: 400 })
    const group = await prisma.group.findUnique({ where: { id: data.groupId }, select: { id: true, createdByUserId: true } })
    if (!group || group.createdByUserId !== user.id) {
      return NextResponse.json({ error: 'You can only promote a group you own.' }, { status: 403 })
    }
    entityId = group.id
  } else if (data.entityType === 'EVENT') {
    if (!data.startDate || !data.endDate) {
      return NextResponse.json({ error: 'startDate and endDate are required for an event' }, { status: 400 })
    }
    const event = await prisma.event.create({
      data: {
        title: data.title,
        slug,
        description: data.description,
        eventType: 'COMMUNITY_EVENT',
        category: data.category ?? 'Community',
        startDate: new Date(data.startDate),
        endDate: new Date(data.endDate),
        location: data.location,
        isFree: true,
        gallery: '[]',
        status: 'DRAFT',
        submittedByUserId: user.id,
      },
    })
    entityId = event.id
  } else {
    const listing = await prisma.programListing.create({
      data: {
        title: data.title,
        slug,
        description: data.description,
        category: data.category,
        website: data.website,
        contactInfo: data.contactInfo,
        status: 'PENDING_APPROVAL',
        submittedByUserId: user.id,
      },
    })
    entityId = listing.id
  }

  const promotion = await prisma.promotionRequest.create({
    data: {
      userId: user.id,
      entityType: data.entityType,
      entityId,
      details: data as object,
      status: 'PENDING',
      moderationFlag: moderation.flagged ? moderation.reason ?? 'Flagged for review' : null,
    },
  })

  // Slice 25b: promotion review is a staff/admin queue.
  await notifyAdmins(
    {
      severity: 'ACTION',
      title: 'New listing to review',
      message: `A ${data.entityType.toLowerCase()} listing "${data.title}" is waiting for review.`,
      link: '/admin/promotions',
    },
    { staff: true, exclude: user.id }
  )
  return NextResponse.json({ promotion }, { status: 201 })
}

import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { moderatePromotionRequest } from '@/lib/ai/agents'
import { rateLimit } from '@/lib/rate-limit'
import { notifyAdmins } from '@/lib/notifications/emit'
import { ListingError, createListing, listMyListings } from '@/lib/listings/listings'

const groupSchema = z.object({
  entityType: z.literal('GROUP'),
  title: z.string().min(3).max(200),
  description: z.string().min(10).max(5000),
  category: z.string().max(80).optional(),
  // The caller's own EXISTING group (Groups are not created by promoting
  // them, unlike Event/ProgramListing -- see PromotionEntityType).
  groupId: z.string().min(1),
})

async function sessionUser() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return null
  return prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
}

/**
 * GET /api/promotions?mine=1[&type=EVENT|PROGRAM] -- the signed-in caller's
 * own listing requests, newest first. With `type`, each row carries the
 * current listing (Slice 25c) so the studio can show and edit it.
 */
export async function GET(req: NextRequest) {
  const user = await sessionUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const params = new URL(req.url).searchParams
  if (params.get('mine') !== '1') return NextResponse.json({ error: 'Only ?mine=1 is supported' }, { status: 400 })
  const type = params.get('type')
  if (type === 'EVENT' || type === 'PROGRAM') {
    return NextResponse.json({ listings: await listMyListings(user.id, type) })
  }

  const promotions = await prisma.promotionRequest.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: 'desc' },
  })
  return NextResponse.json({ promotions })
}

/**
 * POST /api/promotions -- submit an event or program listing (or promote an
 * existing group). Events and programs are created DRAFT/PENDING_APPROVAL with
 * the PromotionRequest that carries them through review; a FREE listing goes
 * live on approval, a PAID one after its listing fee (Slice 25c). The
 * moderation agent only leaves an advisory flag; it never blocks submission.
 */
export async function POST(req: NextRequest) {
  const user = await sessionUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { success } = rateLimit({ key: `listing-create:${user.id}`, limit: 20, windowMs: 60 * 60_000 })
  if (!success) return NextResponse.json({ error: 'Too many submissions. Try again later.' }, { status: 429 })

  const body = await req.json().catch(() => null)
  const isGroup = (body as { entityType?: unknown } | null)?.entityType === 'GROUP'

  let promotion
  let label: string
  let title: string
  if (isGroup) {
    const parsed = groupSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 })
    }
    const data = parsed.data
    const group = await prisma.group.findUnique({ where: { id: data.groupId }, select: { id: true, createdByUserId: true } })
    if (!group || group.createdByUserId !== user.id) {
      return NextResponse.json({ error: 'You can only promote a group you own.' }, { status: 403 })
    }
    const moderation = await moderatePromotionRequest({ title: data.title, details: data.description })
    promotion = await prisma.promotionRequest.create({
      data: {
        userId: user.id,
        entityType: 'GROUP',
        entityId: group.id,
        details: data as object,
        status: 'PENDING',
        moderationFlag: moderation.flagged ? moderation.reason ?? 'Flagged for review' : null,
      },
    })
    label = 'group'
    title = data.title
  } else {
    try {
      const created = await createListing(user.id, body)
      promotion = created.promotion
    } catch (err) {
      if (err instanceof ListingError) return NextResponse.json({ error: err.message }, { status: err.status })
      throw err
    }
    label = promotion.entityType.toLowerCase()
    title = (promotion.details as { title?: string }).title ?? 'Untitled'
  }

  // Slice 25b: listing review is a staff/admin queue.
  await notifyAdmins(
    {
      severity: 'ACTION',
      title: 'New listing to review',
      message: `A ${label} listing "${title}" is waiting for review.`,
      link: '/admin/promotions',
    },
    { staff: true, exclude: user.id }
  )
  return NextResponse.json({ promotion }, { status: 201 })
}

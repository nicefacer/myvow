import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { moderateTestimonial } from '@/lib/ai/agents'
import { stripLinks } from '@/lib/text/strip-links'
import { notifyAdmins } from '@/lib/notifications/emit'
import { EMAIL_LIMITS, emailRateLimit } from '@/lib/security/email-rate-limit'

const bodySchema = z.object({
  title: z.string().max(160).optional(),
  // Minimum length is enforced in the handler, and only when no video is
  // attached -- a video-only testimonial has no text.
  body: z.string().max(5000).optional().default(''),
  imageUrl: z.string().url().optional(),
  anonymous: z.boolean().optional(),
  videoMediaId: z.string().uuid().optional(),
})

/**
 * GET /api/testimonials
 *   - default: APPROVED testimonials only, paginated — the public wall.
 *   - ?mine=1: the signed-in caller's own submissions, any status.
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const mine = searchParams.get('mine') === '1'

  if (mine) {
    const session = await getServerSession(authOptions)
    if (!session?.user?.email) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
      select: { id: true },
    })
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const testimonials = await prisma.testimonial.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        title: true,
        body: true,
        imageUrl: true,
        videoMediaId: true,
        status: true,
        createdAt: true,
        approvedAt: true,
      },
    })
    return NextResponse.json({ testimonials })
  }

  const page = Math.max(1, parseInt(searchParams.get('page') ?? '1', 10) || 1)
  const limit = Math.min(50, Math.max(1, parseInt(searchParams.get('limit') ?? '20', 10) || 20))

  const [testimonials, total] = await Promise.all([
    prisma.testimonial.findMany({
      where: { status: 'APPROVED' },
      orderBy: { approvedAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
      select: {
        id: true,
        authorDisplayName: true,
        title: true,
        body: true,
        imageUrl: true,
        videoMediaId: true,
        approvedAt: true,
      },
    }),
    prisma.testimonial.count({ where: { status: 'APPROVED' } }),
  ])

  return NextResponse.json({ testimonials, total, page, totalPages: Math.ceil(total / limit) })
}

/**
 * POST /api/testimonials — any signed-in member of any plan can share a
 * testimony. Always lands PENDING; the moderation agent only leaves an
 * advisory note for the admin queue, never auto-approves or blocks.
 */
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true, displayName: true },
  })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // Each submission emails the admins (notifyAdmins below).
  const limited = emailRateLimit('testimonial', user.id, EMAIL_LIMITS.memberToStaff)
  if (limited) return limited

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid request' },
      { status: 400 }
    )
  }

  const { videoMediaId } = parsed.data

  // Text is required unless a video carries the testimony.
  if (!videoMediaId && parsed.data.body.length < 20) {
    return NextResponse.json(
      { error: 'Share at least 20 characters, or add a video.' },
      { status: 400 }
    )
  }

  // A video may only be attached if the caller owns it, it is a testimonial
  // video, and its upload finished. Without this a leaked media UUID could be
  // attached to someone else's submission and opened publicly on approval.
  if (videoMediaId) {
    const media = await prisma.mediaObject.findUnique({
      where: { id: videoMediaId },
      select: { ownerUserId: true, purpose: true, status: true },
    })
    if (
      !media ||
      media.ownerUserId !== user.id ||
      media.purpose !== 'testimonial-video' ||
      media.status !== 'READY'
    ) {
      return NextResponse.json({ error: 'Invalid video.' }, { status: 400 })
    }
  }

  // Links are removed silently (after validation, so length rules still apply
  // to what the member typed). A link-only body is empty once stripped; that
  // is only acceptable when a video carries the testimony.
  const title = stripLinks(parsed.data.title ?? '').trim()
  const body = stripLinks(parsed.data.body).trim()
  if (!body && !videoMediaId) {
    return NextResponse.json({ error: 'Add a few words or a video.' }, { status: 400 })
  }

  // Never the sealed identity name -- displayName is the public, non-PHI pen
  // name, the same field blog bylines use. Anonymous falls back to a fixed
  // label rather than leaving the byline blank.
  const authorDisplayName = parsed.data.anonymous
    ? 'A MyVow member'
    : user.displayName?.trim() || 'A MyVow member'

  const moderation = await moderateTestimonial({
    title: title || undefined,
    body,
  })

  const testimonial = await prisma.testimonial.create({
    data: {
      userId: user.id,
      authorDisplayName,
      title: title || null,
      body,
      imageUrl: parsed.data.imageUrl,
      videoMediaId: videoMediaId ?? null,
      status: 'PENDING',
      moderationFlag: moderation.flagged ? moderation.reason ?? 'Flagged for review' : null,
    },
    select: { id: true, status: true, createdAt: true },
  })

  // Slice 25b: a testimony waits for staff review.
  await notifyAdmins(
    {
      severity: 'ACTION',
      title: 'New testimony to review',
      message: testimonial.status === 'PENDING' ? 'A testimony was submitted and is waiting for review.' : 'A testimony was submitted.',
      link: '/admin/content-approval',
    },
    { staff: true, exclude: user.id }
  )
  return NextResponse.json({ testimonial }, { status: 201 })
}

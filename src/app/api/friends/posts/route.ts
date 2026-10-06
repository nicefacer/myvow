import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { moderateCommunityContent } from '@/lib/ai/agents'
import { getIdentities } from '@/lib/identity'
import { GroupSocialError, notifyGroupOfPost, resolveGroupTag } from '@/lib/groups/social'

const bodySchema = z.object({
  content: z.string().min(1).max(3000),
  mediaUrl: z.string().url().optional(),
  mediaType: z.enum(['IMAGE', 'VIDEO']).optional(),
  isAnonymous: z.boolean().optional(),
  taggedUserIds: z.array(z.string()).max(10).optional(),
  groupId: z.string().min(1).optional(),
  groupOnly: z.boolean().optional(),
})

/**
 * POST /api/friends/posts -- share to your own feed: blog-style text,
 * an image/video link, and optional friend tags. Same content policy and
 * moderation agent as The Village (Slice 4).
 */
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 })
  }

  // Fail closed: a non-member tag is a 404 and nothing is stored; groupOnly
  // without a group is a 400.
  let groupTag: { groupId: string | null; groupOnly: boolean }
  try {
    groupTag = await resolveGroupTag(user.id, parsed.data)
  } catch (err) {
    if (err instanceof GroupSocialError) return NextResponse.json({ error: err.message }, { status: err.status })
    throw err
  }

  const moderation = await moderateCommunityContent({ content: parsed.data.content })

  const post = await prisma.friendPost.create({
    data: {
      authorId: user.id,
      groupId: groupTag.groupId,
      groupOnly: groupTag.groupOnly,
      content: parsed.data.content,
      mediaUrl: parsed.data.mediaUrl,
      mediaType: parsed.data.mediaType,
      isAnonymous: parsed.data.isAnonymous ?? false,
      moderationStatus: moderation.status,
      moderationFlag: moderation.status !== 'APPROVED' ? moderation.reason ?? null : null,
      tags: parsed.data.taggedUserIds?.length
        ? { create: parsed.data.taggedUserIds.map((taggedUserId) => ({ taggedUserId })) }
        : undefined,
    },
    select: { id: true, moderationStatus: true, createdAt: true },
  })

  // Only an approved, group-tagged post notifies the group.
  if (groupTag.groupId && post.moderationStatus === 'APPROVED') {
    await notifyGroupOfPost({ groupId: groupTag.groupId, authorId: user.id, kind: 'post' })
  }

  return NextResponse.json({ post }, { status: 201 })
}

/** GET /api/friends/posts?mine=1 -- the caller's own posts, any status. */
export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const mine = new URL(req.url).searchParams.get('mine') === '1'
  if (!mine) return NextResponse.json({ error: 'Only ?mine=1 is supported' }, { status: 400 })

  const posts = await prisma.friendPost.findMany({
    where: { authorId: user.id },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true, content: true, mediaUrl: true, mediaType: true,
      moderationStatus: true, moderationFlag: true, likeCount: true, repostCount: true, createdAt: true,
    },
  })

  return NextResponse.json({ posts })
}

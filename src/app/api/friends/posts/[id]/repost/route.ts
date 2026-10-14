import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { moderateCommunityContent } from '@/lib/ai/agents'
import { recomputeFriendPostEngagement } from '@/lib/friends/engagement'
import { canViewGroupTagged } from '@/lib/groups/social'

const bodySchema = z.object({ comment: z.string().max(1000).optional() })

/** Reposts a friend post: a new post pointing back at the original. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const original = await prisma.friendPost.findUnique({ where: { id }, select: { id: true, authorId: true, groupId: true, groupOnly: true } })
  if (!original || !(await canViewGroupTagged(original, user.id))) {
    return NextResponse.json({ error: 'Post not found' }, { status: 404 })
  }
  // A group-only post must not be re-shared outside its group.
  if (original.groupOnly) {
    return NextResponse.json({ error: 'A group-only post cannot be reposted.' }, { status: 400 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})))
  const comment = parsed.success ? (parsed.data.comment ?? '') : ''
  const moderation = comment.trim() ? await moderateCommunityContent({ content: comment }) : { status: 'APPROVED' as const }

  await prisma.$transaction([
    prisma.friendPost.create({
      data: {
        authorId: user.id,
        content: comment.trim(),
        repostOfId: id,
        moderationStatus: moderation.status,
        moderationFlag: moderation.status !== 'APPROVED' ? moderation.reason ?? null : null,
      },
    }),
    prisma.friendPost.update({ where: { id }, data: { repostCount: { increment: 1 } } }),
  ])
  await recomputeFriendPostEngagement(id)

  return NextResponse.json({ ok: true }, { status: 201 })
}

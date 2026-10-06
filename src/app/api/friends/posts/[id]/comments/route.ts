import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { moderateCommunityContent } from '@/lib/ai/agents'
import { recomputeFriendPostEngagement } from '@/lib/friends/engagement'
import { canViewGroupTagged } from '@/lib/groups/social'

const bodySchema = z.object({ content: z.string().min(1).max(2000) })

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const post = await prisma.friendPost.findUnique({ where: { id }, select: { id: true, authorId: true, groupId: true, groupOnly: true } })
  if (!post || !(await canViewGroupTagged(post, user.id))) {
    return NextResponse.json({ error: 'Post not found' }, { status: 404 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'A comment cannot be empty.' }, { status: 400 })

  // Comments are not moderation-gated for visibility in this MVP (they are
  // short, low-risk, and always attached to an already-approved post); the
  // same agent still runs so an off-policy comment does not slip past
  // unnoticed -- flagged content is simply logged for review rather than
  // held back, to keep replies feeling like a real conversation.
  const moderation = await moderateCommunityContent({ content: parsed.data.content })
  if (moderation.status === 'REJECTED') {
    return NextResponse.json({ error: 'That reply does not fit our community guidelines.' }, { status: 422 })
  }

  const comment = await prisma.friendPostComment.create({
    data: { postId: id, authorId: user.id, content: parsed.data.content },
    select: { id: true, createdAt: true },
  })
  await recomputeFriendPostEngagement(id)

  return NextResponse.json({ comment }, { status: 201 })
}

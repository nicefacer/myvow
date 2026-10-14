import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { recomputeFriendPostEngagement } from '@/lib/friends/engagement'
import { canViewGroupTagged } from '@/lib/groups/social'

/** Toggles the caller's like on a friend post. */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const post = await prisma.friendPost.findUnique({ where: { id }, select: { id: true, authorId: true, groupId: true, groupOnly: true } })
  if (!post || !(await canViewGroupTagged(post, user.id))) {
    return NextResponse.json({ error: 'Post not found' }, { status: 404 })
  }

  const existing = await prisma.friendPostLike.findUnique({ where: { postId_userId: { postId: id, userId: user.id } } })
  if (existing) {
    await prisma.friendPostLike.delete({ where: { id: existing.id } })
  } else {
    await prisma.friendPostLike.create({ data: { postId: id, userId: user.id } })
  }
  await recomputeFriendPostEngagement(id)

  return NextResponse.json({ liked: !existing })
}

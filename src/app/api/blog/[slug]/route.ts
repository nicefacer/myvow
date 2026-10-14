import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { canViewGroupTagged } from '@/lib/groups/social'

export async function GET(_: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const post = await prisma.blogPost.findUnique({
    where: { slug },
    include: {
      author: { select: { displayName: true, avatar: true } },
      comments: {
        where: { isApproved: true },
        // The byline uses the comment's own stored authorName (non-PHI), so the
        // user relation is only for the avatar -- no name is joined off User.
        include: { user: { select: { avatar: true } } },
        orderBy: { createdAt: 'desc' },
      },
    },
  })

  if (!post) return NextResponse.json({ error: 'Post not found' }, { status: 404 })

  // A group-only article is a 404 to everyone outside its group (and signed out).
  if (post.groupOnly) {
    const session = await getServerSession(authOptions)
    const viewerId: string | null = (session?.user as any)?.id ?? null
    if (!(await canViewGroupTagged(post, viewerId))) {
      return NextResponse.json({ error: 'Post not found' }, { status: 404 })
    }
  }

  // Increment view count
  await prisma.blogPost.update({ where: { id: post.id }, data: { views: { increment: 1 } } })

  return NextResponse.json({ post })
}

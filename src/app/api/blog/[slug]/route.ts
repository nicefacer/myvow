import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'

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

  // Increment view count
  await prisma.blogPost.update({ where: { id: post.id }, data: { views: { increment: 1 } } })

  return NextResponse.json({ post })
}

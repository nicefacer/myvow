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

  const session = await getServerSession(authOptions)
  const viewerId: string | null = (session?.user as any)?.id ?? null
  const viewerRole: string | null = (session?.user as any)?.role ?? null

  // Only a PUBLISHED post is public. This route read by slug alone and
  // returned the row whatever its status, so a DRAFT or a PENDING_APPROVAL
  // article -- the ones held back precisely because nobody has approved them
  // -- was readable by anyone who guessed or was told the slug, which
  // slugify() makes guessable from the title. The approval gate in POST
  // decided the status and then nothing enforced it.
  //
  // The author still reads their own drafts (the composer previews them), and
  // so do the administrators who work the approval queue.
  if (post.status !== 'PUBLISHED') {
    const isAuthor = viewerId !== null && viewerId === post.authorId
    const isApprover = viewerRole === 'ADMIN' || viewerRole === 'SUPER_ADMIN'
    if (!isAuthor && !isApprover) {
      return NextResponse.json({ error: 'Post not found' }, { status: 404 })
    }
  }

  // A COMMUNITY post is members-only, the same rule the collection GET
  // applies: signed out, it does not exist.
  if (post.audience === 'COMMUNITY' && !viewerId) {
    return NextResponse.json({ error: 'Post not found' }, { status: 404 })
  }

  // A group-only article is a 404 to everyone outside its group (and signed out).
  if (post.groupOnly) {
    if (!(await canViewGroupTagged(post, viewerId))) {
      return NextResponse.json({ error: 'Post not found' }, { status: 404 })
    }
  }

  // Increment view count
  await prisma.blogPost.update({ where: { id: post.id }, data: { views: { increment: 1 } } })

  return NextResponse.json({ post })
}

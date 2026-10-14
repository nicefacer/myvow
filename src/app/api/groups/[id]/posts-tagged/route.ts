import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { getIdentities } from '@/lib/identity'
import { blockedUserIdsFor } from '@/lib/social/block'
import { GroupSocialError, assertGroupMember } from '@/lib/groups/social'

/**
 * GET /api/groups/[id]/posts-tagged -- member-only (404 for non-members).
 * Friend posts and blog articles that authors tagged to this group, newest
 * first. Only approved / published content; discovery fields only.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  try {
    await assertGroupMember(user.id, id)
  } catch (err) {
    if (err instanceof GroupSocialError) return NextResponse.json({ error: err.message }, { status: err.status })
    throw err
  }

  const blocked = await blockedUserIdsFor(user.id)

  const [friendPosts, articles] = await Promise.all([
    prisma.friendPost.findMany({
      where: { groupId: id, moderationStatus: 'APPROVED', authorId: { notIn: blocked } },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { id: true, content: true, authorId: true, isAnonymous: true, groupOnly: true, createdAt: true },
    }),
    prisma.blogPost.findMany({
      where: { groupId: id, status: 'PUBLISHED', authorId: { notIn: blocked } },
      orderBy: { publishedAt: 'desc' },
      take: 50,
      select: { id: true, title: true, slug: true, excerpt: true, authorId: true, groupOnly: true, publishedAt: true, createdAt: true },
    }),
  ])

  const identities = await getIdentities([...friendPosts.map((p) => p.authorId), ...articles.map((a) => a.authorId)])
  const nameFor = (userId: string, anon = false) =>
    anon ? 'Anonymous' : identities.get(userId)?.firstName ?? 'A member'

  return NextResponse.json({
    friendPosts: friendPosts.map((p) => ({
      id: p.id,
      content: p.content,
      author: nameFor(p.authorId, p.isAnonymous),
      groupOnly: p.groupOnly,
      createdAt: p.createdAt,
    })),
    articles: articles.map((a) => ({
      id: a.id,
      title: a.title,
      slug: a.slug,
      excerpt: a.excerpt,
      author: nameFor(a.authorId),
      groupOnly: a.groupOnly,
      publishedAt: a.publishedAt ?? a.createdAt,
    })),
  })
}

import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { getIdentities } from '@/lib/identity'

/**
 * The human backstop behind moderateCommunityContent() (Slice 4 spec): every
 * PENDING (flagged-but-not-removed) Village post/comment and Group post,
 * across all three content types, in one staff queue.
 */
export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const staff = await prisma.user.findUnique({ where: { email: session.user.email }, select: { role: true } })
  if (!staff || !['STAFF', 'ADMIN', 'SUPER_ADMIN'].includes(staff.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const [posts, comments, groupPosts] = await Promise.all([
    prisma.covenantCommunityPost.findMany({
      where: { moderationStatus: 'PENDING' },
      orderBy: { createdAt: 'asc' },
      select: { id: true, content: true, isAnonymous: true, userId: true, moderationFlag: true, createdAt: true },
    }),
    prisma.covenantCommunityComment.findMany({
      where: { moderationStatus: 'PENDING' },
      orderBy: { createdAt: 'asc' },
      select: { id: true, content: true, isAnonymous: true, userId: true, moderationFlag: true, createdAt: true },
    }),
    prisma.groupPost.findMany({
      where: { moderationStatus: 'PENDING' },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true, content: true, isAnonymous: true, authorId: true, moderationFlag: true, createdAt: true,
        group: { select: { name: true } },
      },
    }),
  ])

  const identities = await getIdentities([
    ...posts.map((p) => p.userId),
    ...comments.map((c) => c.userId),
    ...groupPosts.map((g) => g.authorId),
  ])
  const nameFor = (userId: string, anon: boolean) =>
    anon ? 'Anonymous' : identities.get(userId)?.firstName ?? 'A member'

  return NextResponse.json({
    items: [
      ...posts.map((p) => ({
        type: 'village_post' as const,
        id: p.id,
        content: p.content,
        author: nameFor(p.userId, p.isAnonymous),
        context: 'The Village',
        moderationFlag: p.moderationFlag,
        createdAt: p.createdAt,
      })),
      ...comments.map((c) => ({
        type: 'village_comment' as const,
        id: c.id,
        content: c.content,
        author: nameFor(c.userId, c.isAnonymous),
        context: 'The Village (reply)',
        moderationFlag: c.moderationFlag,
        createdAt: c.createdAt,
      })),
      ...groupPosts.map((g) => ({
        type: 'group_post' as const,
        id: g.id,
        content: g.content,
        author: nameFor(g.authorId, g.isAnonymous),
        context: `Group: ${g.group.name}`,
        moderationFlag: g.moderationFlag,
        createdAt: g.createdAt,
      })),
    ].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()),
  })
}

import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { getIdentities } from '@/lib/identity'
import { blockedUserIdsFor } from '@/lib/social/block'
import { groupOnlyVisibility } from '@/lib/groups/social'

/**
 * The caller's feed: APPROVED posts from people they follow (plus their
 * own), engagement-ranked then recency -- the same ordering rule as The
 * Village (Slice 4).
 */
export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const following = await prisma.follow.findMany({ where: { followerId: user.id }, select: { followingId: true } })
  // Hide anyone the caller blocked or who blocked the caller (both directions).
  const blocked = await blockedUserIdsFor(user.id)
  const authorIds = [user.id, ...following.map((f) => f.followingId)].filter((id) => !blocked.includes(id))

  // Group-only posts are visible only to members of the post's group.
  const groupVisibility = await groupOnlyVisibility(user.id)

  const posts = await prisma.friendPost.findMany({
    where: {
      authorId: { in: authorIds, notIn: blocked },
      moderationStatus: 'APPROVED',
      AND: [
        // Also hide reposts of a blocked user's post.
        { OR: [{ repostOfId: null }, { repostOf: { authorId: { notIn: blocked } } }] },
        groupVisibility,
      ],
    },
    orderBy: [{ engagementScore: 'desc' }, { createdAt: 'desc' }],
    take: 50,
    include: {
      repostOf: { select: { id: true, content: true, authorId: true, isAnonymous: true } },
      tags: { select: { taggedUserId: true } },
      likes: { where: { userId: user.id }, select: { id: true } },
      _count: { select: { comments: true } },
    },
  })

  const identities = await getIdentities([
    ...posts.map((p) => p.authorId),
    ...posts.flatMap((p) => (p.repostOf ? [p.repostOf.authorId] : [])),
    ...posts.flatMap((p) => p.tags.map((t) => t.taggedUserId)),
  ])
  const nameFor = (userId: string, anon = false) =>
    anon ? 'Anonymous' : identities.get(userId)?.firstName ?? 'A member'

  return NextResponse.json({
    posts: posts.map((p) => ({
      id: p.id,
      content: p.content,
      mediaUrl: p.mediaUrl,
      mediaType: p.mediaType,
      author: nameFor(p.authorId, p.isAnonymous),
      authorId: p.authorId,
      createdAt: p.createdAt,
      likeCount: p.likeCount,
      repostCount: p.repostCount,
      commentCount: p._count.comments,
      likedByMe: p.likes.length > 0,
      taggedNames: p.tags.map((t) => nameFor(t.taggedUserId)),
      repostOf: p.repostOf
        ? { content: p.repostOf.content, author: nameFor(p.repostOf.authorId, p.repostOf.isAnonymous) }
        : null,
    })),
  })
}

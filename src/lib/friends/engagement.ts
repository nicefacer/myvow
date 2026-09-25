import { prisma } from '@/lib/prisma'

/**
 * FriendPost engagement scoring -- the same weighting as The Village
 * (src/app/actions/covenant-community.ts), kept in a shared lib rather than
 * a route file: a Next.js route module may only export its HTTP handlers
 * plus a fixed set of config symbols, so helper functions used by more than
 * one friends route live here instead.
 */
export function scoreForCounts(likeCount: number, repostCount: number, commentCount: number): number {
  return likeCount * 3 + repostCount * 5 + commentCount
}

/** Recomputes and stores a FriendPost's likeCount/engagementScore from its current counters. */
export async function recomputeFriendPostEngagement(postId: string): Promise<void> {
  const [likeCount, commentCount, post] = await Promise.all([
    prisma.friendPostLike.count({ where: { postId } }),
    prisma.friendPostComment.count({ where: { postId } }),
    prisma.friendPost.findUnique({ where: { id: postId }, select: { repostCount: true } }),
  ])
  await prisma.friendPost.update({
    where: { id: postId },
    data: { likeCount, engagementScore: scoreForCounts(likeCount, post?.repostCount ?? 0, commentCount) },
  })
}

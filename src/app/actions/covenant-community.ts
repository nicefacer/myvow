'use server'

import { prisma } from '@/lib/prisma'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { revalidatePath } from 'next/cache'
import { moderateCommunityContent } from '@/lib/ai/agents'

async function requireUserId(): Promise<string> {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) throw new Error('Unauthorized')
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!user) throw new Error('User not found')
  return user.id
}

/** Engagement score: a simple weighted sum -- likes count more than reposts count more than comments. */
function scoreFor(likeCount: number, repostCount: number, commentCount: number): number {
  return likeCount * 3 + repostCount * 5 + commentCount
}

export async function createCovenantCommunityPost(content: string, roomId: string, isAnonymous: boolean = false) {
  const userId = await requireUserId()

  // Off-policy content is removed outright; sensitive content is held for
  // staff review; everything else publishes immediately. This is the
  // moderation agent from Slice 4 -- never blocks the submission itself,
  // only decides what status it lands in.
  const moderation = await moderateCommunityContent({ content })

  await prisma.covenantCommunityPost.create({
    data: {
      content,
      roomId,
      userId,
      isAnonymous,
      moderationStatus: moderation.status,
      moderationFlag: moderation.status !== 'APPROVED' ? moderation.reason ?? null : null,
    },
  })

  revalidatePath('/community')
  revalidatePath(`/community/${roomId}`)
}

export async function createCovenantCommunityComment(content: string, postId: string, isAnonymous: boolean = false) {
  const userId = await requireUserId()

  const moderation = await moderateCommunityContent({ content })

  const comment = await prisma.covenantCommunityComment.create({
    data: {
      content,
      postId,
      userId,
      isAnonymous,
      moderationStatus: moderation.status,
      moderationFlag: moderation.status !== 'APPROVED' ? moderation.reason ?? null : null,
    },
    select: { post: { select: { roomId: true } } },
  })

  // Comments count toward engagement even when the comment itself is still
  // pending review -- the post got a reply, which is the signal being
  // scored, and the comment's own visibility is gated separately by its
  // moderationStatus wherever it is read.
  await recomputeEngagement(postId)

  revalidatePath('/community', 'layout')
  revalidatePath(`/community/${comment.post.roomId}`)
}

/** Recomputes and stores a post's engagementScore from its current counters. */
async function recomputeEngagement(postId: string) {
  const [likeCount, commentCount, post] = await Promise.all([
    prisma.communityPostLike.count({ where: { postId } }),
    prisma.covenantCommunityComment.count({ where: { postId } }),
    prisma.covenantCommunityPost.findUnique({ where: { id: postId }, select: { repostCount: true } }),
  ])
  await prisma.covenantCommunityPost.update({
    where: { id: postId },
    data: {
      likeCount,
      engagementScore: scoreFor(likeCount, post?.repostCount ?? 0, commentCount),
    },
  })
}

/** Toggles the caller's like on a post. Returns the new liked state. */
export async function toggleCommunityPostLike(postId: string): Promise<{ liked: boolean }> {
  const userId = await requireUserId()

  const existing = await prisma.communityPostLike.findUnique({
    where: { postId_userId: { postId, userId } },
  })

  if (existing) {
    await prisma.communityPostLike.delete({ where: { id: existing.id } })
  } else {
    await prisma.communityPostLike.create({ data: { postId, userId } })
  }
  await recomputeEngagement(postId)

  const post = await prisma.covenantCommunityPost.findUnique({ where: { id: postId }, select: { roomId: true } })
  if (post) revalidatePath(`/community/${post.roomId}`)

  return { liked: !existing }
}

/** Toggles the caller's follow on a thread. Returns the new followed state. */
export async function toggleCommunityPostFollow(postId: string): Promise<{ following: boolean }> {
  const userId = await requireUserId()

  const existing = await prisma.communityPostFollow.findUnique({
    where: { postId_userId: { postId, userId } },
  })

  if (existing) {
    await prisma.communityPostFollow.delete({ where: { id: existing.id } })
  } else {
    await prisma.communityPostFollow.create({ data: { postId, userId } })
  }

  return { following: !existing }
}

/**
 * Reposts a thread: a new post in the same room that points back at the
 * original via repostOfId, optionally with the reposter's own comment as
 * its content. The original's repostCount and engagementScore update.
 */
export async function repostCommunityPost(postId: string, comment: string = '') {
  const userId = await requireUserId()

  const original = await prisma.covenantCommunityPost.findUnique({
    where: { id: postId },
    select: { roomId: true },
  })
  if (!original) throw new Error('Post not found')

  const moderation = comment.trim()
    ? await moderateCommunityContent({ content: comment })
    : { status: 'APPROVED' as const }

  await prisma.$transaction([
    prisma.covenantCommunityPost.create({
      data: {
        content: comment.trim(),
        roomId: original.roomId,
        userId,
        repostOfId: postId,
        moderationStatus: moderation.status,
        moderationFlag: moderation.status !== 'APPROVED' ? moderation.reason ?? null : null,
      },
    }),
    prisma.covenantCommunityPost.update({
      where: { id: postId },
      data: { repostCount: { increment: 1 } },
    }),
  ])
  await recomputeEngagement(postId)

  revalidatePath(`/community/${original.roomId}`)
}

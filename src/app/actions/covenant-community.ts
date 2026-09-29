'use server'

import { prisma } from '@/lib/prisma'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { revalidatePath } from 'next/cache'
import { moderateCommunityContent } from '@/lib/ai/agents'
import { sanitizeCommunityText } from '@/lib/community/sanitize'
import { assertCommunityMedia } from '@/lib/community/media'
import { canModerateRoom } from '@/lib/community/access'
import { isBanned } from '@/lib/community/rooms'
import type { Prisma } from '@prisma/client'

async function requireUserId(): Promise<string> {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) throw new Error('Unauthorized')
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!user) throw new Error('User not found')
  return user.id
}

/** A 404 that hides existence from strangers -- used for both "no such row" and "not yours". */
function notFoundError(message = 'Not found'): Error & { status: number } {
  const err = new Error(message) as Error & { status: number }
  err.status = 404
  return err
}

const MAX_POST_MEDIA = 10
const MAX_TITLE_LEN = 300

/** Engagement score: a simple weighted sum -- likes count more than reposts count more than comments. */
function scoreFor(likeCount: number, repostCount: number, commentCount: number): number {
  return likeCount * 3 + repostCount * 5 + commentCount
}

/**
 * Creates a post, optionally titled and with up to MAX_POST_MEDIA media
 * attachments. Each mediaId is re-verified inside the same transaction via
 * assertCommunityMedia (caller-owned, READY, community media, this room) so
 * a post can never end up pointing at someone else's or a stale upload.
 */
export async function createCovenantCommunityPost(input: {
  roomId: string
  content: string
  title?: string
  isAnonymous?: boolean
  mediaIds?: string[]
}): Promise<{ id: string }> {
  const userId = await requireUserId()
  const { roomId } = input

  // A member banned from this room can no longer post into it -- refused as
  // a 404 (never a 403) so the room's existence/membership isn't leaked.
  if (await isBanned(roomId, userId)) throw notFoundError()

  const content = sanitizeCommunityText(input.content)
  const title = input.title !== undefined ? sanitizeCommunityText(input.title, MAX_TITLE_LEN) || null : null

  // Off-policy content is removed outright; sensitive content is held for
  // staff review; everything else publishes immediately. This is the
  // moderation agent from Slice 4 -- never blocks the submission itself,
  // only decides what status it lands in.
  const moderation = await moderateCommunityContent({ content })

  const mediaIds = (input.mediaIds ?? []).slice(0, MAX_POST_MEDIA)

  const post = await prisma.$transaction(async (tx) => {
    const created = await tx.covenantCommunityPost.create({
      data: {
        content,
        title,
        roomId,
        userId,
        isAnonymous: input.isAnonymous ?? false,
        moderationStatus: moderation.status,
        moderationFlag: moderation.status !== 'APPROVED' ? moderation.reason ?? null : null,
      },
    })

    for (let i = 0; i < mediaIds.length; i++) {
      const kind = await assertCommunityMedia(tx, roomId, userId, mediaIds[i])
      await tx.covenantCommunityPostMedia.create({
        data: { postId: created.id, mediaId: mediaIds[i], kind, position: i },
      })
    }

    return created
  })

  revalidatePath('/community')
  revalidatePath(`/community/${roomId}`)

  return { id: post.id }
}

/**
 * Owner-only edit: re-sanitises content/title, re-runs moderation when the
 * content changes, and -- when mediaIds is provided -- replaces the post's
 * whole media set (each id re-verified via assertCommunityMedia). A
 * stranger, or an edit of a soft-deleted post, is refused with a 404 so
 * existence is not leaked.
 */
export async function editCommunityPost(
  postId: string,
  patch: { content?: string; title?: string; mediaIds?: string[] }
): Promise<void> {
  const userId = await requireUserId()

  const existing = await prisma.covenantCommunityPost.findUnique({
    where: { id: postId },
    select: { userId: true, roomId: true, deletedAt: true },
  })
  if (!existing || existing.deletedAt || existing.userId !== userId) throw notFoundError()

  const content = patch.content !== undefined ? sanitizeCommunityText(patch.content) : undefined
  const title = patch.title !== undefined ? sanitizeCommunityText(patch.title, MAX_TITLE_LEN) || null : undefined
  const moderation = content !== undefined ? await moderateCommunityContent({ content }) : null

  const data: Prisma.CovenantCommunityPostUpdateInput = { editedAt: new Date() }
  if (content !== undefined) data.content = content
  if (title !== undefined) data.title = title
  if (moderation) {
    data.moderationStatus = moderation.status
    data.moderationFlag = moderation.status !== 'APPROVED' ? moderation.reason ?? null : null
  }

  await prisma.$transaction(async (tx) => {
    await tx.covenantCommunityPost.update({ where: { id: postId }, data })

    if (patch.mediaIds !== undefined) {
      await tx.covenantCommunityPostMedia.deleteMany({ where: { postId } })
      const mediaIds = patch.mediaIds.slice(0, MAX_POST_MEDIA)
      for (let i = 0; i < mediaIds.length; i++) {
        const kind = await assertCommunityMedia(tx, existing.roomId, userId, mediaIds[i])
        await tx.covenantCommunityPostMedia.create({
          data: { postId, mediaId: mediaIds[i], kind, position: i },
        })
      }
    }
  })

  revalidatePath('/community')
  revalidatePath(`/community/${existing.roomId}`)
}

/**
 * Soft-deletes a post: the owner, or a manager/admin of the post's room
 * (canModerateRoom), may delete; anyone else gets a 404. Engagement is
 * recomputed afterward since a deleted post's comments/likes still exist
 * as rows but should no longer be counted by readers going forward.
 */
export async function deleteCommunityPost(postId: string): Promise<void> {
  const userId = await requireUserId()

  const post = await prisma.covenantCommunityPost.findUnique({
    where: { id: postId },
    select: { userId: true, roomId: true, deletedAt: true, room: { select: { managerId: true } } },
  })
  if (!post || post.deletedAt) throw notFoundError()

  if (post.userId !== userId) {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true } })
    if (!user || !canModerateRoom(user, post.room)) throw notFoundError()
  }

  await prisma.covenantCommunityPost.update({ where: { id: postId }, data: { deletedAt: new Date() } })
  await recomputeEngagement(postId)

  revalidatePath('/community')
  revalidatePath(`/community/${post.roomId}`)
}

export async function createCovenantCommunityComment(content: string, postId: string, isAnonymous: boolean = false) {
  const userId = await requireUserId()

  const post = await prisma.covenantCommunityPost.findUnique({
    where: { id: postId },
    select: { roomId: true },
  })
  if (!post) throw notFoundError()

  // A member banned from the post's room can no longer comment on it --
  // refused as a 404 (never a 403), matching createCovenantCommunityPost.
  if (await isBanned(post.roomId, userId)) throw notFoundError()

  const moderation = await moderateCommunityContent({ content })

  await prisma.covenantCommunityComment.create({
    data: {
      content,
      postId,
      userId,
      isAnonymous,
      moderationStatus: moderation.status,
      moderationFlag: moderation.status !== 'APPROVED' ? moderation.reason ?? null : null,
    },
  })

  // Comments count toward engagement even when the comment itself is still
  // pending review -- the post got a reply, which is the signal being
  // scored, and the comment's own visibility is gated separately by its
  // moderationStatus wherever it is read.
  await recomputeEngagement(postId)

  revalidatePath('/community', 'layout')
  revalidatePath(`/community/${post.roomId}`)
}

/** Recomputes and stores a post's engagementScore from its current counters. */
async function recomputeEngagement(postId: string) {
  const [likeCount, commentCount, post] = await Promise.all([
    prisma.communityPostLike.count({ where: { postId } }),
    // Soft-deleted comments no longer count toward engagement.
    prisma.covenantCommunityComment.count({ where: { postId, deletedAt: null } }),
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

/**
 * Owner-only edit: re-sanitises and re-moderates the comment, and sets
 * editedAt. A stranger, or an edit of a soft-deleted comment, is refused
 * with a 404.
 */
export async function editCommunityComment(commentId: string, content: string): Promise<void> {
  const userId = await requireUserId()

  const existing = await prisma.covenantCommunityComment.findUnique({
    where: { id: commentId },
    select: { userId: true, deletedAt: true },
  })
  if (!existing || existing.deletedAt || existing.userId !== userId) throw notFoundError()

  const sanitized = sanitizeCommunityText(content)
  const moderation = await moderateCommunityContent({ content: sanitized })

  await prisma.covenantCommunityComment.update({
    where: { id: commentId },
    data: {
      content: sanitized,
      editedAt: new Date(),
      moderationStatus: moderation.status,
      moderationFlag: moderation.status !== 'APPROVED' ? moderation.reason ?? null : null,
    },
  })
}

/**
 * Soft-deletes a comment: the owner, or a manager/admin of the comment's
 * room (canModerateRoom), may delete; anyone else gets a 404. The parent
 * post's engagement is recomputed afterward since deleted comments no
 * longer count.
 */
export async function deleteCommunityComment(commentId: string): Promise<void> {
  const userId = await requireUserId()

  const comment = await prisma.covenantCommunityComment.findUnique({
    where: { id: commentId },
    select: {
      userId: true,
      deletedAt: true,
      postId: true,
      post: { select: { room: { select: { managerId: true } } } },
    },
  })
  if (!comment || comment.deletedAt) throw notFoundError()

  if (comment.userId !== userId) {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true } })
    if (!user || !canModerateRoom(user, comment.post.room)) throw notFoundError()
  }

  await prisma.covenantCommunityComment.update({ where: { id: commentId }, data: { deletedAt: new Date() } })
  await recomputeEngagement(comment.postId)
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

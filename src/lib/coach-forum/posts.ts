/**
 * Posting, commenting, liking and reposting in a coach forum.
 *
 * Every write resolves the caller's role first and refuses anyone who may not
 * post. The engagement score mirrors the global community's weighting so the
 * two feeds rank consistently.
 */

import { prisma } from '@/lib/prisma'
import { moderateCommunityContent } from '@/lib/ai/agents'
import { notifyUser, notifyUsers } from '@/lib/notifications/emit'
import { viewerRoleFor, canView, canPost, canComment, type ForumRole, type ForumSettings } from './access'

export class ForumError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message)
    this.name = 'ForumError'
  }
}

/** Likes weigh most, then reposts, then comments -- same as covenant-community. */
export function scoreFor(likeCount: number, repostCount: number, commentCount: number): number {
  return likeCount * 3 + repostCount * 5 + commentCount
}

async function recomputeEngagement(postId: string): Promise<void> {
  const post = await prisma.coachForumPost.findUnique({
    where: { id: postId },
    select: { likeCount: true, repostCount: true, commentCount: true },
  })
  if (!post) return
  await prisma.coachForumPost.update({
    where: { id: postId },
    data: { engagementScore: scoreFor(post.likeCount, post.repostCount, post.commentCount) },
  })
}

type ForumAction = 'view' | 'post' | 'comment'

/**
 * Resolve the caller's role and the forum's settings, then gate the action:
 * 404 for no access, 403 when the role/settings forbid it. 'view' covers likes
 * (engagement open to anyone who can see the forum), 'post' covers creating a
 * post or repost, 'comment' covers comments.
 */
async function assertCan(
  forumId: string,
  userId: string,
  action: ForumAction
): Promise<{ role: ForumRole; forum: ForumSettings & { postApprovalRequired: boolean } }> {
  const role = await viewerRoleFor(forumId, userId)
  if (role === 'NONE') throw new ForumError(404, 'Forum not found.')
  const forum = await prisma.coachForum.findUnique({
    where: { id: forumId },
    select: { isActive: true, membersCanPost: true, allowComments: true, postApprovalRequired: true },
  })
  if (!forum) throw new ForumError(404, 'Forum not found.')
  const allowed =
    action === 'post' ? canPost(role, forum) : action === 'comment' ? canComment(role, forum) : canView(role, forum)
  if (!allowed) {
    const message =
      action === 'comment' ? 'You cannot comment in this forum.' : 'You cannot post in this forum.'
    throw new ForumError(403, message)
  }
  return { role, forum }
}

export interface CreatePostInput {
  title: string
  content: string
  categoryId?: string | null
}

/**
 * Create a post. The status is decided by the forum's approval setting and the
 * AI moderation pass: the owner's posts are always APPROVED; a member's post is
 * PENDING when the forum requires approval, otherwise it follows moderation
 * (which may hold or reject off-policy content). Submission itself never blocks.
 */
export async function createPost(forumId: string, userId: string, input: CreatePostInput) {
  const { role, forum } = await assertCan(forumId, userId, 'post')
  if (!input.title.trim()) throw new ForumError(400, 'A post needs a title.')
  if (!input.content.trim()) throw new ForumError(400, 'A post needs a body.')

  if (input.categoryId) {
    const category = await prisma.coachForumCategory.findFirst({
      where: { id: input.categoryId, forumId },
      select: { id: true },
    })
    if (!category) throw new ForumError(400, 'That category does not belong to this forum.')
  }

  const moderation = await moderateCommunityContent({ content: `${input.title}\n\n${input.content}` })

  let status = moderation.status
  if (role !== 'OWNER' && forum.postApprovalRequired && status === 'APPROVED') {
    status = 'PENDING'
  }
  if (role === 'OWNER') status = 'APPROVED'

  const post = await prisma.coachForumPost.create({
    data: {
      forumId,
      categoryId: input.categoryId ?? null,
      authorUserId: userId,
      title: input.title.trim(),
      content: input.content.trim(),
      moderationStatus: status,
      moderationFlag: status !== 'APPROVED' ? moderation.reason ?? null : null,
    },
  })

  // Slice 25b: the coach hears about activity in her forum. A post held for her
  // approval is an ACTION alert; her own posts notify nobody.
  if (role !== 'OWNER' && status !== 'REJECTED') {
    const ownerUserId = await forumOwnerUserId(forumId)
    await notifyUser(ownerUserId === userId ? null : ownerUserId, {
      category: 'community',
      severity: status === 'PENDING' ? 'ACTION' : 'INFO',
      title: status === 'PENDING' ? 'A forum post needs your approval' : 'New post in your forum',
      message:
        status === 'PENDING'
          ? `"${post.title}" is waiting for you to approve it.`
          : `A member posted "${post.title}".`,
      area: 'forum',
    })
  }
  return post
}

/** The coach (User id) who owns a forum, or null. Best-effort. */
async function forumOwnerUserId(forumId: string): Promise<string | null> {
  try {
    const forum = await prisma.coachForum.findUnique({
      where: { id: forumId },
      select: { profile: { select: { userId: true } } },
    })
    return forum?.profile.userId ?? null
  } catch {
    return null
  }
}

/**
 * The forum feed: approved posts plus the viewer's own pending ones, pinned
 * first, then by engagement and recency. Optionally filtered to a category.
 */
export async function listPosts(
  forumId: string,
  viewerUserId: string,
  opts: { categoryId?: string } = {}
) {
  return prisma.coachForumPost.findMany({
    where: {
      forumId,
      ...(opts.categoryId ? { categoryId: opts.categoryId } : {}),
      repostOfId: null,
      // Approved posts for everyone, plus the viewer's own posts that are not
      // rejected (so they still see something they wrote that is awaiting
      // approval, but a rejected post disappears for them too).
      OR: [
        { moderationStatus: 'APPROVED' },
        { authorUserId: viewerUserId, moderationStatus: 'PENDING' },
      ],
    },
    orderBy: [{ isPinned: 'desc' }, { engagementScore: 'desc' }, { createdAt: 'desc' }],
    include: {
      author: { select: { firstName: true, lastName: true } },
      category: { select: { id: true, name: true } },
      comments: {
        orderBy: { createdAt: 'asc' },
        include: { author: { select: { firstName: true, lastName: true } } },
      },
      likes: { where: { userId: viewerUserId }, select: { id: true } },
    },
  })
}

export async function createComment(forumId: string, postId: string, userId: string, content: string) {
  await assertCan(forumId, userId, 'comment')
  if (!content.trim()) throw new ForumError(400, 'A comment cannot be empty.')
  const post = await prisma.coachForumPost.findFirst({
    where: { id: postId, forumId },
    select: { id: true, title: true, authorUserId: true },
  })
  if (!post) throw new ForumError(404, 'Post not found.')

  const moderation = await moderateCommunityContent({ content })
  const comment = await prisma.$transaction(async (tx) => {
    const c = await tx.coachForumComment.create({
      data: { postId, authorUserId: userId, content: content.trim() },
    })
    await tx.coachForumPost.update({
      where: { id: postId },
      data: { commentCount: { increment: 1 } },
    })
    return c
  })
  await recomputeEngagement(postId)
  // Off-policy comments are recorded but the count still moves; a follow-up
  // moderation UI can hide them. Kept simple and non-blocking, like posts.
  void moderation

  // Slice 25b: the post's author and the forum's coach hear about a reply,
  // never the commenter herself (notifyUsers drops the actor).
  const ownerUserId = await forumOwnerUserId(forumId)
  await notifyUsers(
    [post.authorUserId, ownerUserId].filter((id): id is string => Boolean(id)),
    {
      category: 'community',
      title: 'New comment',
      message: `Someone replied to "${post.title}".`,
      area: 'forum',
    },
    { exclude: userId }
  )
  return comment
}

/** Toggle the caller's like. Returns the new liked state. */
export async function toggleLike(forumId: string, postId: string, userId: string): Promise<{ liked: boolean }> {
  await assertCan(forumId, userId, 'view')
  const post = await prisma.coachForumPost.findFirst({
    where: { id: postId, forumId },
    select: { id: true },
  })
  if (!post) throw new ForumError(404, 'Post not found.')

  const existing = await prisma.coachForumPostLike.findUnique({
    where: { postId_userId: { postId, userId } },
  })
  if (existing) {
    await prisma.$transaction([
      prisma.coachForumPostLike.delete({ where: { id: existing.id } }),
      prisma.coachForumPost.update({ where: { id: postId }, data: { likeCount: { decrement: 1 } } }),
    ])
  } else {
    await prisma.$transaction([
      prisma.coachForumPostLike.create({ data: { postId, userId } }),
      prisma.coachForumPost.update({ where: { id: postId }, data: { likeCount: { increment: 1 } } }),
    ])
  }
  await recomputeEngagement(postId)
  return { liked: !existing }
}

/** Repost a thread with an optional comment, incrementing the original's count. */
export async function repost(forumId: string, postId: string, userId: string, comment = '') {
  await assertCan(forumId, userId, 'post')
  const original = await prisma.coachForumPost.findFirst({
    where: { id: postId, forumId },
    select: { id: true, categoryId: true, title: true },
  })
  if (!original) throw new ForumError(404, 'Post not found.')

  const created = await prisma.$transaction(async (tx) => {
    const c = await tx.coachForumPost.create({
      data: {
        forumId,
        categoryId: original.categoryId,
        authorUserId: userId,
        title: `Repost: ${original.title}`,
        content: comment.trim(),
        moderationStatus: 'APPROVED',
        repostOfId: postId,
      },
    })
    await tx.coachForumPost.update({
      where: { id: postId },
      data: { repostCount: { increment: 1 } },
    })
    return c
  })
  await recomputeEngagement(postId)
  return created
}

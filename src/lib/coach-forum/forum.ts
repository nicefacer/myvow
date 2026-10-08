/**
 * Coach-side forum management: settings, categories, members and moderation.
 * Everything here is owner-only; callers resolve the owner's forum via
 * ownerForumFor() and pass its id, so a coach can only ever act on their own.
 */

import { prisma } from '@/lib/prisma'
import { slugify, uniqueSlug } from '@/lib/coach-products/slug'
import { ForumError } from './posts'

export async function updateSettings(
  forumId: string,
  patch: {
    name?: string
    description?: string | null
    guidelines?: string | null
    postApprovalRequired?: boolean
    isActive?: boolean
    slogan?: string | null
    brandColor?: string | null
    contactEmail?: string | null
    contactUrl?: string | null
    membersCanPost?: boolean
    allowComments?: boolean
    showMemberCount?: boolean
  }
) {
  return prisma.coachForum.update({ where: { id: forumId }, data: patch })
}

// --- Categories ------------------------------------------------------------

export async function listCategories(forumId: string) {
  return prisma.coachForumCategory.findMany({
    where: { forumId },
    orderBy: { sortOrder: 'asc' },
  })
}

export async function createCategory(forumId: string, name: string, description?: string | null) {
  if (!name.trim()) throw new ForumError(400, 'A category needs a name.')
  const existing = await prisma.coachForumCategory.findMany({
    where: { forumId },
    select: { slug: true },
  })
  const slug = uniqueSlug(slugify(name), existing.map((c) => c.slug))
  const count = await prisma.coachForumCategory.count({ where: { forumId } })
  return prisma.coachForumCategory.create({
    data: { forumId, name: name.trim(), slug, description: description ?? null, sortOrder: count },
  })
}

export async function updateCategory(
  forumId: string,
  categoryId: string,
  patch: { name?: string; description?: string | null; sortOrder?: number }
) {
  const owned = await prisma.coachForumCategory.findFirst({
    where: { id: categoryId, forumId },
    select: { id: true },
  })
  if (!owned) throw new ForumError(404, 'Category not found.')
  return prisma.coachForumCategory.update({ where: { id: categoryId }, data: patch })
}

export async function deleteCategory(forumId: string, categoryId: string) {
  const owned = await prisma.coachForumCategory.findFirst({
    where: { id: categoryId, forumId },
    select: { id: true },
  })
  if (!owned) throw new ForumError(404, 'Category not found.')
  // Posts keep existing; their categoryId is set null by the FK.
  await prisma.coachForumCategory.delete({ where: { id: categoryId } })
}

// --- Members ---------------------------------------------------------------

export async function listMembers(forumId: string) {
  return prisma.coachForumMember.findMany({
    where: { forumId },
    orderBy: { createdAt: 'desc' },
    include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } },
  })
}

/**
 * Add a member by their email. The person must already have a MyVow account
 * (the forum is for existing clients). A previously banned member is reactivated.
 */
export async function addMemberByEmail(forumId: string, email: string) {
  const normalized = email.trim().toLowerCase()
  if (!normalized) throw new ForumError(400, 'Enter an email address.')
  const user = await prisma.user.findUnique({ where: { email: normalized }, select: { id: true } })
  if (!user) throw new ForumError(404, 'No MyVow member has that email address.')

  const forum = await prisma.coachForum.findUnique({
    where: { id: forumId },
    select: { profile: { select: { userId: true } } },
  })
  if (forum?.profile.userId === user.id) {
    throw new ForumError(400, 'You are the owner of this forum.')
  }

  return prisma.coachForumMember.upsert({
    where: { forumId_userId: { forumId, userId: user.id } },
    create: { forumId, userId: user.id, status: 'ACTIVE' },
    update: { status: 'ACTIVE' },
    include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } },
  })
}

export async function setMemberStatus(forumId: string, userId: string, status: 'ACTIVE' | 'BANNED') {
  const member = await prisma.coachForumMember.findUnique({
    where: { forumId_userId: { forumId, userId } },
    select: { id: true },
  })
  if (!member) throw new ForumError(404, 'Member not found.')
  return prisma.coachForumMember.update({
    where: { forumId_userId: { forumId, userId } },
    data: { status },
  })
}

export async function removeMember(forumId: string, userId: string) {
  const member = await prisma.coachForumMember.findUnique({
    where: { forumId_userId: { forumId, userId } },
    select: { id: true },
  })
  if (!member) throw new ForumError(404, 'Member not found.')
  await prisma.coachForumMember.delete({ where: { forumId_userId: { forumId, userId } } })
}

// --- Moderation (owner only) ----------------------------------------------

async function ownedPost(forumId: string, postId: string) {
  const post = await prisma.coachForumPost.findFirst({
    where: { id: postId, forumId },
    select: { id: true },
  })
  if (!post) throw new ForumError(404, 'Post not found.')
  return post
}

export async function approvePost(forumId: string, postId: string) {
  await ownedPost(forumId, postId)
  return prisma.coachForumPost.update({
    where: { id: postId },
    data: { moderationStatus: 'APPROVED', moderationFlag: null },
  })
}

export async function deletePost(forumId: string, postId: string) {
  await ownedPost(forumId, postId)
  await prisma.coachForumPost.delete({ where: { id: postId } })
}

export async function setPinned(forumId: string, postId: string, isPinned: boolean) {
  await ownedPost(forumId, postId)
  return prisma.coachForumPost.update({ where: { id: postId }, data: { isPinned } })
}

/** Posts awaiting approval, for the coach's moderation queue. */
export async function listPendingPosts(forumId: string) {
  return prisma.coachForumPost.findMany({
    where: { forumId, moderationStatus: 'PENDING' },
    orderBy: { createdAt: 'asc' },
    include: { author: { select: { firstName: true, lastName: true } }, category: { select: { name: true } } },
  })
}

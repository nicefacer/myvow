/**
 * Who may do what in a coach forum, and how to resolve a viewer's role.
 *
 * The role is the single gate every forum action goes through: the coach who
 * owns the profile is OWNER, an ACTIVE member is MEMBER, a banned member is
 * BANNED, and everyone else is NONE. Pure predicates (canPost/canModerate/
 * canView) are unit-tested; the resolvers hit the database.
 */

import { prisma } from '@/lib/prisma'
import type { CoachForum } from '@prisma/client'

export type ForumRole = 'OWNER' | 'MEMBER' | 'BANNED' | 'NONE'

/** Owner and active members may post, comment, like and repost. */
export function canPost(role: ForumRole): boolean {
  return role === 'OWNER' || role === 'MEMBER'
}

/** Only the owning coach moderates. */
export function canModerate(role: ForumRole): boolean {
  return role === 'OWNER'
}

/** Owner and active members may read the feed. */
export function canView(role: ForumRole): boolean {
  return role === 'OWNER' || role === 'MEMBER'
}

const DEFAULT_GUIDELINES =
  'Be kind and respectful. This is a supportive space — no judgement, no sharing others private details.'

/**
 * The forum owned by this coach, created lazily on first use. Returns null when
 * the user has no coach profile (only coaches own a forum).
 */
export async function ownerForumFor(userId: string): Promise<CoachForum | null> {
  const profile = await prisma.coachProfile.findUnique({
    where: { userId },
    select: { id: true, displayName: true },
  })
  if (!profile) return null

  const existing = await prisma.coachForum.findUnique({ where: { profileId: profile.id } })
  if (existing) return existing

  return prisma.coachForum.create({
    data: {
      profileId: profile.id,
      name: `${profile.displayName}'s Community`,
      guidelines: DEFAULT_GUIDELINES,
    },
  })
}

/** The caller's role in a given forum. */
export async function viewerRoleFor(forumId: string, userId: string | null): Promise<ForumRole> {
  if (!userId) return 'NONE'
  const forum = await prisma.coachForum.findUnique({
    where: { id: forumId },
    select: { profile: { select: { userId: true } } },
  })
  if (!forum) return 'NONE'
  if (forum.profile.userId === userId) return 'OWNER'

  const member = await prisma.coachForumMember.findUnique({
    where: { forumId_userId: { forumId, userId } },
    select: { status: true },
  })
  if (!member) return 'NONE'
  return member.status === 'BANNED' ? 'BANNED' : 'MEMBER'
}

/** Forums a user is an ACTIVE member of, for their dashboard. */
export async function memberForumsFor(userId: string) {
  const memberships = await prisma.coachForumMember.findMany({
    where: { userId, status: 'ACTIVE' },
    select: {
      forum: {
        select: {
          id: true,
          name: true,
          description: true,
          profile: { select: { handle: true, displayName: true, avatar: true } },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  })
  return memberships.map((m) => m.forum)
}

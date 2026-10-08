/**
 * Who may do what in a coach forum, and how to resolve a viewer's role.
 *
 * The role is the single gate every forum action goes through: the coach who
 * owns the profile is OWNER, an ACTIVE member is MEMBER, a banned member is
 * BANNED, and everyone else is NONE. Pure predicates (canView/canPost/
 * canComment/canModerate) are unit-tested; the resolvers hit the database.
 */

import { prisma } from '@/lib/prisma'
import type { CoachForum } from '@prisma/client'

export type ForumRole = 'OWNER' | 'MEMBER' | 'BANNED' | 'NONE'

/** The per-forum switches a coach controls from My Forum settings. */
export type ForumSettings = { isActive: boolean; membersCanPost: boolean; allowComments: boolean }

/**
 * The owner always has access (even to a disabled forum); a member needs the
 * forum to be active; banned and non-members never do.
 */
export function canView(role: ForumRole, s: Pick<ForumSettings, 'isActive'>): boolean {
  if (role === 'OWNER') return true
  if (role === 'MEMBER') return s.isActive
  return false
}

/** Owner always posts; a member needs an active forum that lets members post. */
export function canPost(role: ForumRole, s: Pick<ForumSettings, 'isActive' | 'membersCanPost'>): boolean {
  if (role === 'OWNER') return true
  return role === 'MEMBER' && s.isActive && s.membersCanPost
}

/** Owner always comments; a member needs an active forum with comments allowed. */
export function canComment(role: ForumRole, s: Pick<ForumSettings, 'isActive' | 'allowComments'>): boolean {
  if (role === 'OWNER') return true
  return role === 'MEMBER' && s.isActive && s.allowComments
}

/** Only the owning coach moderates. */
export function canModerate(role: ForumRole): boolean {
  return role === 'OWNER'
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

/** Active forums a user is an ACTIVE member of, for their dashboard (disabled forums drop off). */
export async function memberForumsFor(userId: string) {
  const memberships = await prisma.coachForumMember.findMany({
    where: { userId, status: 'ACTIVE', forum: { isActive: true } },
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

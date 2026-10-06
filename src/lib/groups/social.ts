/**
 * Slice 15c-2: group-tagged friend posts / blog articles.
 *
 * - assertGroupMember: fail-closed membership gate (404, not 403, so a
 *   non-member cannot probe which groups exist).
 * - friendsInGroup: count-only "N of your friends are here".
 * - visibility helpers: a groupOnly post is visible only to members of its
 *   group (and its author); signed-out viewers never see one.
 * - notifyGroupOfPost: best-effort notice to the other members. Notice
 *   content only -- no post body, no PHI.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import { isBlockedEither } from '@/lib/social/block'
import { notifyMany } from '@/lib/notifications/notify'

export class GroupSocialError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'GroupSocialError'
    this.status = status
  }
}

/** Throws a 404 error unless the user holds a GroupMembership of the group. */
export async function assertGroupMember(userId: string, groupId: string): Promise<void> {
  if (!userId || !groupId) throw new GroupSocialError(404, 'Group not found.')
  const membership = await prisma.groupMembership.findUnique({
    where: { groupId_userId: { groupId, userId } },
    select: { id: true },
  })
  if (!membership) throw new GroupSocialError(404, 'Group not found.')
}

/**
 * How many of the viewer's FRIENDS (mutual follow) are members of the group,
 * excluding anyone blocked in either direction. Count only -- no identities.
 */
export async function friendsInGroup(groupId: string, viewerId: string): Promise<number> {
  const members = await prisma.groupMembership.findMany({
    where: { groupId, userId: { not: viewerId } },
    select: { userId: true },
  })
  const memberIds = members.map((m) => m.userId)
  if (memberIds.length === 0) return 0

  const [outgoing, incoming] = await Promise.all([
    prisma.follow.findMany({
      where: { followerId: viewerId, followingId: { in: memberIds } },
      select: { followingId: true },
    }),
    prisma.follow.findMany({
      where: { followingId: viewerId, followerId: { in: memberIds } },
      select: { followerId: true },
    }),
  ])
  const followedBack = new Set(incoming.map((f) => f.followerId))
  const mutual = outgoing.map((f) => f.followingId).filter((id) => followedBack.has(id))

  let count = 0
  for (const id of mutual) {
    if (!(await isBlockedEither(viewerId, id))) count += 1
  }
  return count
}

export interface GroupTagInput {
  groupId?: unknown
  groupOnly?: unknown
}

/**
 * Validates + normalizes the optional group tag on a create request.
 * groupOnly requires a groupId (400); a groupId requires membership (404).
 */
export async function resolveGroupTag(
  authorId: string,
  input: GroupTagInput,
): Promise<{ groupId: string | null; groupOnly: boolean }> {
  const groupId = typeof input.groupId === 'string' && input.groupId.trim() ? input.groupId.trim() : null
  const groupOnly = input.groupOnly === true
  if (input.groupOnly !== undefined && typeof input.groupOnly !== 'boolean') {
    throw new GroupSocialError(400, 'groupOnly must be true or false.')
  }
  if (groupOnly && !groupId) {
    throw new GroupSocialError(400, 'Choose a group to share with this group only.')
  }
  if (groupId) await assertGroupMember(authorId, groupId)
  return { groupId, groupOnly }
}

/** Ids of every group the user belongs to. */
export async function memberGroupIds(userId: string): Promise<string[]> {
  const rows = await prisma.groupMembership.findMany({ where: { userId }, select: { groupId: true } })
  return rows.map((r) => r.groupId)
}

/**
 * Prisma where-fragment (FriendPost / BlogPost) hiding groupOnly rows from
 * anyone who is not a member of the row's group. A null viewer (signed out)
 * never sees a groupOnly row. The author always sees their own.
 */
export async function groupOnlyVisibility(viewerId: string | null): Promise<Record<string, unknown>> {
  if (!viewerId) return { groupOnly: false }
  const groupIds = await memberGroupIds(viewerId)
  return {
    OR: [{ groupOnly: false }, { groupId: { in: groupIds } }, { authorId: viewerId }],
  }
}

/** True when the viewer may read a post with this group tag. */
export async function canViewGroupTagged(
  post: { groupOnly: boolean; groupId: string | null; authorId: string },
  viewerId: string | null,
): Promise<boolean> {
  if (!post.groupOnly) return true
  if (!viewerId) return false
  if (post.authorId === viewerId) return true
  if (!post.groupId) return false
  const row = await prisma.groupMembership.findUnique({
    where: { groupId_userId: { groupId: post.groupId, userId: viewerId } },
    select: { id: true },
  })
  return Boolean(row)
}

/**
 * Notifies the group's other members that a tagged post went live.
 * Best-effort: never throws into the publish path.
 */
export async function notifyGroupOfPost(opts: {
  groupId: string
  authorId: string
  kind: 'post' | 'article'
}): Promise<void> {
  try {
    const group = await prisma.group.findUnique({ where: { id: opts.groupId }, select: { id: true } })
    const members = await prisma.groupMembership.findMany({
      where: { groupId: opts.groupId, userId: { not: opts.authorId } },
      select: { userId: true },
    })
    const otherMemberIds = members.map((m) => m.userId)
    if (!group || otherMemberIds.length === 0) return
    await notifyMany(otherMemberIds, {
      category: 'group',
      // Generic title: a group name can be sensitive and may show on a lock screen.
      title: 'New post in your group',
      message: `A member shared a new ${opts.kind} with your group.`,
      link: '/groups',
    })
  } catch {
    console.warn('[groups] group post notification failed')
  }
}

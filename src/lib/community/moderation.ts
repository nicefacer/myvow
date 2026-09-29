import { prisma } from '@/lib/prisma'

/**
 * The human backstop behind moderateCommunityContent() (Slice 4): that agent
 * already sets a post's moderationStatus (PENDING/REJECTED/APPROVED) at
 * create time. This is the query that escalates the flagged ones to the
 * right human -- a room's assigned manager (CovenantCommunityRoom.managerId,
 * see canModerateRoom in @/lib/community/access) sees only their own rooms'
 * items; ADMIN/SUPER_ADMIN see every room's queue. No new DB column: the
 * escalation is entirely a query over room.managerId.
 */
export async function pendingForModerator(user: { id: string; role: string }) {
  const isAdmin = user.role === 'ADMIN' || user.role === 'SUPER_ADMIN'
  const roomWhere = isAdmin ? {} : { managerId: user.id }

  const posts = await prisma.covenantCommunityPost.findMany({
    where: { deletedAt: null, moderationStatus: { in: ['PENDING', 'REJECTED'] }, room: roomWhere },
    orderBy: { createdAt: 'asc' },
    include: { room: { select: { id: true, name: true, managerId: true } } },
  })

  // Flagged comments reach a room only through their post (comments have no
  // roomId of their own), so scope through `post.room` with the same
  // roomWhere the posts query uses above.
  const comments = await prisma.covenantCommunityComment.findMany({
    where: { deletedAt: null, moderationStatus: { in: ['PENDING', 'REJECTED'] }, post: { room: roomWhere } },
    orderBy: { createdAt: 'asc' },
    include: { post: { select: { id: true, room: { select: { id: true, name: true, managerId: true } } } } },
  })

  return { posts, comments }
}

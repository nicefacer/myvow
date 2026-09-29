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
  return prisma.covenantCommunityPost.findMany({
    where: { deletedAt: null, moderationStatus: { in: ['PENDING', 'REJECTED'] }, room: roomWhere },
    orderBy: { createdAt: 'asc' },
    include: { room: { select: { id: true, name: true, managerId: true } } },
  })
}

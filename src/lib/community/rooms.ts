import { prisma } from '@/lib/prisma'

/**
 * Rooms domain for the community forum (Slice 13). Admin-facing CRUD for
 * CovenantCommunityRoom plus the per-room ban list (CovenantCommunityRoomBan).
 * Room-level moderation authority (who may call updateRoom/ban/unban) is
 * decided by callers via canModerateRoom() in ./access; this module only
 * performs the writes.
 */

export async function listRooms(opts: { includeInactive?: boolean } = {}) {
  return prisma.covenantCommunityRoom.findMany({
    where: opts.includeInactive ? {} : { activeStatus: true },
    orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
  })
}

export async function createRoom(input: {
  name: string
  description: string
  managerId?: string | null
  iconKey?: string | null
}) {
  const max = await prisma.covenantCommunityRoom.aggregate({ _max: { position: true } })
  return prisma.covenantCommunityRoom.create({
    data: {
      name: input.name.trim().slice(0, 120),
      description: input.description.trim().slice(0, 1000),
      managerId: input.managerId ?? null,
      iconKey: input.iconKey ?? null,
      position: (max._max.position ?? -1) + 1,
    },
  })
}

export async function updateRoom(
  roomId: string,
  patch: {
    name?: string
    description?: string
    iconKey?: string | null
    position?: number
    activeStatus?: boolean
    managerId?: string | null
  }
) {
  return prisma.covenantCommunityRoom.update({ where: { id: roomId }, data: patch })
}

export async function banFromRoom(roomId: string, userId: string, bannedById: string, reason?: string) {
  await prisma.covenantCommunityRoomBan.upsert({
    where: { roomId_userId: { roomId, userId } },
    create: { roomId, userId, bannedById, reason: reason ?? null },
    update: { bannedById, reason: reason ?? null },
  })
}

export async function unbanFromRoom(roomId: string, userId: string) {
  await prisma.covenantCommunityRoomBan.deleteMany({ where: { roomId, userId } })
}

export async function isBanned(roomId: string, userId: string): Promise<boolean> {
  return (await prisma.covenantCommunityRoomBan.count({ where: { roomId, userId } })) > 0
}

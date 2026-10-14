/**
 * Slice 15b / 20b: get-or-create the 1:1 conversation between two users. Uses the
 * same Conversation/ConversationParticipant shape as /api/friends/chat (no
 * groupId, exactly two participants) so there is no parallel scheme. Refused
 * (404, no oracle) when either side has blocked the other.
 *
 * Shared by POST /api/conversations/direct and the coach payment-link route.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import { isBlockedEither } from '@/lib/social/block'

export class DirectConversationError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message)
    this.name = 'DirectConversationError'
  }
}

export async function getOrCreateDirectConversation(aUserId: string, bUserId: string): Promise<string> {
  if (aUserId === bUserId) throw new DirectConversationError(400, 'You cannot message yourself.')
  if (await isBlockedEither(aUserId, bUserId)) throw new DirectConversationError(404, 'User not found.')

  const pairKey = [aUserId, bUserId].sort().join(':')
  return prisma.$transaction(async (tx) => {
    // Serialize concurrent get-or-create calls for the same pair.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'direct:' + pairKey}))`
    const existing = await tx.conversation.findFirst({
      where: {
        groupId: null,
        AND: [{ participants: { some: { userId: aUserId } } }, { participants: { some: { userId: bUserId } } }],
        participants: { every: { userId: { in: [aUserId, bUserId] } } },
      },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    })
    if (existing) return existing.id
    const created = await tx.conversation.create({
      data: { participants: { create: [{ userId: aUserId }, { userId: bUserId }] } },
      select: { id: true },
    })
    return created.id
  })
}

import { prisma } from '@/lib/prisma'

/**
 * Marks the caller's conversations suspended.
 *
 * userId is always in the where clause, even when a conversation id is given.
 * An id-only update would let anyone suspend anyone else's thread by guessing
 * a cuid.
 *
 * Suspends rather than deletes: the point of the panic control is to get the
 * conversation off the screen, not to destroy someone's history. Re-opening it
 * costs one passkey tap.
 */
export async function suspendConversations(
  userId: string,
  conversationId: string | undefined
): Promise<number> {
  const where = conversationId
    ? { userId, id: conversationId, status: 'ACTIVE' as const }
    : { userId, status: 'ACTIVE' as const }

  const result = await prisma.aiConversation.updateMany({
    where,
    data: { status: 'SUSPENDED_BY_USER', suspendedAt: new Date() },
  })
  return result.count
}

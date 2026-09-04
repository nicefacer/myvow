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

/**
 * Records that the panic control was used.
 *
 * This is the only writer of CrisisEvent. The previous one -- POST
 * /api/coach/crisis, deleted alongside the red "Crisis SOS" button it served
 * -- took no session, hardcoded `userId = 'dummy-user-id'`, and swallowed
 * database errors while still returning success. Every row it could have
 * written pointed at a user that does not exist.
 *
 * Only that a panic happened, and how many threads it closed. Never what the
 * conversation contained: the point of the control is to make that content
 * disappear, and logging it here would undo exactly that.
 *
 * Never throws. Telemetry must not be able to break the safety action it is
 * measuring.
 */
export async function recordPanicEvent(userId: string, suspendedCount: number): Promise<void> {
  try {
    await prisma.crisisEvent.create({
      data: {
        userId,
        trigger: 'PANIC_ANCHOR',
        interventions: `SUSPENDED_CONVERSATIONS:${suspendedCount}`,
        // The system already took the action, so nothing is outstanding for a
        // human to work through. Marked resolved so these never accumulate in
        // a review queue as though each one needed attention.
        resolved: true,
      },
    })
  } catch (err) {
    console.error('[panic] could not record telemetry', err)
  }
}

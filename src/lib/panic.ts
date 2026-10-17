import { prisma } from '@/lib/prisma'
import { prismaElevated } from '@/lib/db-elevated'
import { requiresReentry } from '@/lib/reentry'

// ai_conversations is a Phase-1 RLS table (Slice 7). Every writer in this
// file is a safety control (panic, a crisis-triggered lock, the reentry
// unlock) that promises "never throws" and must land regardless of the
// caller's request context -- several of these are also called from deep
// inside the chat pipeline, mid-stream, where threading a fresh
// withRls transaction through is a larger, riskier change than this pass
// takes on. All three stay on the elevated client deliberately.

/**
 * Marks the caller's conversations suspended.
 *
 * userId is always in the where clause, even when a conversation id is given.
 * An id-only update would let anyone suspend anyone else's thread by guessing
 * a cuid.
 *
 * Suspends rather than deletes: the point of the panic control is to get the
 * conversation off the screen, not to destroy someone's history. Re-opening it
 * costs a fresh verification code.
 */
export async function suspendConversations(
  userId: string,
  conversationId: string | undefined
): Promise<number> {
  const where = conversationId
    ? { userId, id: conversationId, status: 'ACTIVE' as const }
    : { userId, status: 'ACTIVE' as const }

  const result = await prismaElevated.aiConversation.updateMany({
    where,
    data: { status: 'SUSPENDED_BY_USER', suspendedAt: new Date() },
  })

  // Invalidate any existing step-up window so returning to counseling
  // strictly requires a fresh verification code. loginVerifiedAt is left
  // alone deliberately: a panic must cost the member her place on screen,
  // not her session.
  try {
    await prisma.user.updateMany({
      where: { id: userId },
      data: { stepUpVerifiedAt: null },
    })
  } catch (err) {
    console.error('[panic] could not clear the step-up window', err)
  }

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


/**
 * Closes a conversation because the safety pipeline tripped.
 *
 * The disclosure promises the app "will freeze the conversation"; this is the
 * server half of that promise, so the freeze survives a page reload rather
 * than living only in client state where a refresh would clear it.
 *
 * Never throws. A crisis response must reach the user even if this write does
 * not land.
 */
export async function lockConversationForSafety(
  userId: string,
  conversationId: string | undefined
): Promise<void> {
  if (!conversationId) return
  try {
    await prismaElevated.aiConversation.updateMany({
      where: { userId, id: conversationId, status: 'ACTIVE' },
      data: { status: 'LOCKED_BY_SAFETY', suspendedAt: new Date() },
    })
  } catch (err) {
    console.error('[safety] could not lock the conversation', err)
  }
}

/**
 * Reopens a thread the user has just proved they own.
 *
 * Scoped by userId, and only lifts the two closed states -- it can never
 * resurrect something closed for another reason.
 */
export async function unlockConversations(userId: string): Promise<number> {
  const result = await prismaElevated.aiConversation.updateMany({
    where: { userId, status: { in: ['SUSPENDED_BY_USER', 'LOCKED_BY_SAFETY'] } },
    data: { status: 'ACTIVE', suspendedAt: null },
  })
  return result.count
}

/**
 * Reopens the closed threads for a member who has just come back from the
 * step-up gate, or returns null if she has not earned it.
 *
 * Reads the stamp itself, from her own row, rather than taking one from the
 * caller: nothing the request carries can claim a code was entered. The same
 * window the unlock route enforces decides, and a remembered browser never
 * sets that stamp, so it cannot satisfy this.
 */
export async function reopenAfterStepUp(userId: string): Promise<number | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { stepUpVerifiedAt: true },
  })
  if (!user) return null
  if (requiresReentry({ status: 'LOCKED_BY_SAFETY' }, user.stepUpVerifiedAt?.getTime() ?? null)) {
    return null
  }
  return unlockConversations(userId)
}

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

  // Invalidate any existing step-up window so returning to counseling
  // strictly requires a fresh verification code. loginVerifiedAt is left
  // alone deliberately: a panic must cost the member her place on screen,
  // not her session.
  //
  // Cleared BEFORE the suspension is written, and the order is the point.
  // Each write is fail-soft, so either can fail alone, and the two failures
  // are not equal. A SUSPENDED_BY_USER thread is reopened by the chat page,
  // which reactivates every suspended thread whenever the stamp is live and
  // never spends it. Suspend first and a failed clear leaves her suspended AND
  // stamped: a reusable key for the rest of the window, so one tap on the chat
  // link, hers or whoever picked up the phone, reopens what she fled, again
  // and again. Clear first and a failed suspension leaves her unsuspended with
  // no stamp: nothing to reopen and no window to ride.
  try {
    await prisma.user.updateMany({
      where: { id: userId },
      data: { stepUpVerifiedAt: null },
    })
  } catch (err) {
    console.error('[panic] could not clear the step-up window', err)
  }

  // Fail-soft as well: POST /api/chatrestore/panic always answers { ok: true },
  // so a failed write must not throw out of it. Reports zero in that case.
  try {
    const result = await prismaElevated.aiConversation.updateMany({
      where,
      data: { status: 'SUSPENDED_BY_USER', suspendedAt: new Date() },
    })
    return result.count
  } catch (err) {
    console.error('[panic] could not suspend the conversations', err)
    return 0
  }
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

  // A lock must demand a code of its own. A code entered a minute before the
  // message that tripped the pipeline is still inside the window, and without
  // this it would lift the lock the moment anyone asked, with no code entered
  // for it.
  //
  // Cleared BEFORE the lock is written, and the order is the point. Each write
  // is fail-soft, so either can fail alone, and the two failures are not
  // equal. Lock first and a failed clear leaves the member locked AND still
  // stamped: the unsafe direction, and the one case the one-shot consumption
  // in reopenAfterStepUp cannot cover, since she may never have asked to
  // resume. Clear first and a failed lock leaves her unlocked with no stamp:
  // safe by construction, not unlikely by luck, because there is nothing for
  // anyone to reopen and no window to ride. A failure of either write must
  // never stop the crisis response reaching the member.
  try {
    await prisma.user.updateMany({
      where: { id: userId },
      data: { stepUpVerifiedAt: null },
    })
  } catch (err) {
    console.error('[safety] could not clear the step-up window', err)
  }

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
 * caller: nothing the request carries can claim a code was entered. The
 * five-minute window decides, and a remembered browser never sets that stamp,
 * so it cannot satisfy this.
 *
 * One code, one reopening. The stamp is spent as it is used: claimed with an
 * update that only matches the value just read, so two requests racing on the
 * same code cannot both win, and cleared before the threads are lifted rather
 * than after. Reopened threads are ACTIVE, which nothing gates, so spending it
 * costs her nothing; what it removes is a live window for a replayed link, a
 * stale tab or a cross-site navigation to fire into. If the reopening itself
 * fails the claim is NOT handed back: her code is lost to our error and she
 * requests another, which costs a minute. Restoring it would make this the one
 * path that writes a non-null stamp without a fresh code, and a safety lock that
 * fired between the claim and the failed unlock would have its clear undone,
 * resurrecting a step-up window across a lock that demands a code of its own.
 * Only a redeemed STEP_UP code ever sets the stamp.
 */
export async function reopenAfterStepUp(userId: string): Promise<number | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { stepUpVerifiedAt: true },
  })
  if (!user?.stepUpVerifiedAt) return null
  if (requiresReentry({ status: 'LOCKED_BY_SAFETY' }, user.stepUpVerifiedAt.getTime())) {
    return null
  }

  const claimed = await prisma.user.updateMany({
    where: { id: userId, stepUpVerifiedAt: user.stepUpVerifiedAt },
    data: { stepUpVerifiedAt: null },
  })
  if (claimed.count !== 1) return null

  return unlockConversations(userId)
}

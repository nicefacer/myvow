import type { AiConversationStatus } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { recordFirewallEvent } from '@/lib/firewall-events'

/**
 * The server half of "the conversation is frozen".
 *
 * lockConversationForSafety and suspendConversations write a status, and the
 * client's crisis screen honours it -- but until this existed nothing on the
 * server read that status back. A stale tab, a client that failed to render
 * the lock, or someone holding the member's phone and calling the API directly
 * kept getting answers on a thread the system (or the member) had closed.
 */

/**
 * Statuses that close a member's counseling to generation.
 *
 * Typed against the Prisma enum so a renamed or removed value fails the build
 * here rather than silently matching nothing in the where clause. Must stay
 * equal to LOCKED_STATUSES in src/lib/reentry.ts -- the passkey that reopens a
 * thread and the guard that refuses one have to agree on what "closed" means,
 * or a member could be refused on a thread the unlock route will never reopen.
 * A test pins the two together.
 */
export const CLOSED_STATUSES: AiConversationStatus[] = ['SUSPENDED_BY_USER', 'LOCKED_BY_SAFETY']

export interface ClosedConversation {
  status: AiConversationStatus
  /** True when the closed thread is the one this request named. */
  requestedThread: boolean
}

/**
 * Whether this member currently has any closed conversation.
 *
 * Deliberately member-wide, not just the requested thread:
 *
 * - suspendConversations with no id closes EVERY active thread and clears the
 *   passkey window, so that "returning to counseling strictly requires fresh
 *   re-authentication". Answering on a brand-new thread would hand the person
 *   the member was hiding from a working assistant -- one whose system prompt
 *   carries the member's case profile -- one tap after the panic.
 * - A safety lock means the system decided the member should not keep typing.
 *   Starting a new thread is continuing to type; the disclosure promises a
 *   screen that cannot be dismissed that way.
 *
 * The way back is the existing one: the passkey step-up, then
 * /api/chatrestore/unlock, whose unlockConversations reopens every closed
 * thread at once -- so a member who has done that is never caught here.
 *
 * Scoped by userId in both queries, so a guessed id belonging to someone else
 * can neither be refused on nor reported as closed.
 */
export async function findClosedConversation(
  userId: string,
  conversationId?: string | null
): Promise<ClosedConversation | null> {
  if (conversationId) {
    const requested = await prisma.aiConversation.findFirst({
      where: { id: conversationId, userId, status: { in: CLOSED_STATUSES } },
      select: { status: true },
    })
    if (requested) return { status: requested.status, requestedThread: true }
  }

  const other = await prisma.aiConversation.findFirst({
    where: { userId, status: { in: CLOSED_STATUSES } },
    orderBy: { suspendedAt: 'desc' },
    select: { status: true },
  })
  return other ? { status: other.status, requestedThread: false } : null
}

/** The audit label, e.g. "locked_by_safety.other_thread". */
export function closedConversationRuleId(closed: ClosedConversation): string {
  return `${closed.status.toLowerCase()}.${closed.requestedThread ? 'this_thread' : 'other_thread'}`
}

/** verdictKind for refused turns, alongside the firewall's own kinds. */
export const CONVERSATION_CLOSED_VERDICT = 'CONVERSATION_CLOSED'

/**
 * What a refused turn returns.
 *
 * HTTP 200 and the structured turn shape, because that is the only path on
 * which both clients (ChatInterface and the AI Workspace) raise CrisisLock:
 * shouldLockForCrisis reads human_escalation.category 'SAFETY'. A 4xx would
 * land in their error branches and show a broken chat instead of the screen
 * with the hotlines and the passkey button.
 *
 * Written for whoever is holding the phone, who may not be the member:
 *
 * - One body for both statuses, so the reply does not say whether the member
 *   fled the screen or the system stopped them.
 * - No thread title, no message, no trigger reason. `reason` is the empty
 *   string rather than null because both clients render the lock only when the
 *   reason is non-null, and CrisisLock prints no reason line for ''.
 * - No risk_level. The Workspace renders it as a badge, and a grade here would
 *   be a statement about the member that this request did not assess.
 *
 * A function rather than a shared constant so no caller can mutate the body
 * another request will send.
 */
export function closedConversationTurn() {
  return {
    acknowledgement: 'This conversation is paused. Unlock it with your passkey to continue.',
    situation_summary: '',
    confirmed_facts: [] as string[],
    important_unknowns: [] as string[],
    emotional_state: '',
    immediate_grounding_action: '',
    next_steps: [] as string[],
    avoid_actions: [] as string[],
    biblical_principle: '',
    scripture_references: [] as string[],
    scripture_explanation: '',
    practical_assignment: '',
    personalised_prayer: '',
    recommended_pathway: '',
    follow_up_questions: [] as string[],
    human_escalation: { required: true, category: 'SAFETY', reason: '' },
  }
}

/**
 * Records a refused turn the way the firewall records its refusals: the
 * pseudonymous subject, which rule, which route -- and never the message,
 * which is exactly the content the closure exists to keep off the record.
 */
export function recordClosedConversationRefusal(input: {
  subjectId: string | null
  closed: ClosedConversation
  route: string
}): void {
  recordFirewallEvent({
    subjectId: input.subjectId,
    verdictKind: CONVERSATION_CLOSED_VERDICT,
    ruleId: closedConversationRuleId(input.closed),
    route: input.route,
  })
}

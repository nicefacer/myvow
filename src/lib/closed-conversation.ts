import type { AiConversationStatus } from '@prisma/client'
import { prismaElevated } from '@/lib/db-elevated'
import { recordFirewallEvent } from '@/lib/firewall-events'

// ai_conversations is a Phase-1 RLS table (Slice 7). This module is a gate
// called from many request handlers before those handlers necessarily have
// the caller's role in hand (only `{ id, subjectId }` is threaded through
// refuseIfCounselingClosed), and it must never wrongly refuse a real owner
// -- so it stays on the elevated client rather than risk a role-threading
// mistake in a safety-relevant gate. Every call site scopes by userId
// itself (see the comments below), which is the same scoping withRls would
// enforce again at the DB layer; that second layer is deferred here.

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
    const requested = await prismaElevated.aiConversation.findFirst({
      where: { id: conversationId, userId, status: { in: CLOSED_STATUSES } },
      select: { status: true },
    })
    if (requested) return { status: requested.status, requestedThread: true }
  }

  const other = await prismaElevated.aiConversation.findFirst({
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

/* ---------------------------------------------------------------------------
   The read side.

   Refusing to generate was only half of the panic exit. Whoever holds the
   phone could no longer get answers, but GET /api/chatrestore/conversations
   and /[id], and every page that resumes a thread, still handed back the
   history and the titles -- which are auto-generated from the member's first
   message, so a title is itself a disclosure.

   Reads use the same member-wide rule as generation, for the same reasons:
   the panic control on the chat screen suspends only the thread on screen,
   but the person fleeing is hiding her counseling, not one thread, and an
   active sibling's history or title says as much as the one she fled. The
   way back is unchanged -- the passkey step-up, then /api/chatrestore/unlock,
   which reopens every closed thread at once -- so there is one notion of
   "closed" and one key for it, and a member past that step is never caught
   here.
   --------------------------------------------------------------------------- */

/**
 * Whether this member's counseling is closed to reading.
 *
 * Scoped to the caller's own userId, so it can only ever answer a question
 * about the person asking. It never takes a conversation id: whether some
 * other member's thread is closed is not something any caller can learn.
 */
export async function isCounselingClosed(userId: string): Promise<boolean> {
  return (await findClosedConversation(userId)) !== null
}

/** Machine-readable code both clients use to raise the crisis screen. */
export const CONVERSATION_CLOSED_CODE = 'CONVERSATION_CLOSED'

/**
 * HTTP status of a refused read.
 *
 * 423 Locked, not 200: a read has no turn shape to smuggle the lock through
 * (that trick is for the chat route's streaming clients), and a success
 * status on a body with no data would be read as "this thread is empty".
 * Not 403 or 404 either, because the member owns the thing and the answer is
 * "unlock it", not "you may not" or "it is gone".
 */
export const CONVERSATION_CLOSED_HTTP_STATUS = 423

/**
 * Body of a refused read. Identical for a safety lock and a panic, and for
 * every id -- the member's own, a missing one, someone else's -- so the
 * response says nothing about which threads exist or why they are closed.
 * A function so no caller can mutate the body another request will send.
 */
export function closedConversationReadBody() {
  return {
    error: 'Your conversations are paused. Unlock them with your passkey to continue.',
    code: CONVERSATION_CLOSED_CODE,
  }
}

/**
 * Checks the caller's counseling and, when it is closed, records the refusal
 * and returns the one response every read route sends. Null means go on.
 *
 * The audit row carries the status and the route, never an id or any content:
 * the id a phone-holder probed is not the member's data to keep.
 */
export async function refuseIfCounselingClosed(
  user: { id: string; subjectId: string | null },
  route: string
): Promise<{ status: number; body: ReturnType<typeof closedConversationReadBody> } | null> {
  const closed = await findClosedConversation(user.id)
  if (!closed) return null
  // Not closedConversationRuleId: a read names no thread of its own, so its
  // "this_thread / other_thread" split would always say other_thread. The
  // read prefix keeps these apart from refused turns in the same table.
  recordFirewallEvent({
    subjectId: user.subjectId,
    verdictKind: CONVERSATION_CLOSED_VERDICT,
    ruleId: `read.${closed.status.toLowerCase()}`,
    route,
  })
  return { status: CONVERSATION_CLOSED_HTTP_STATUS, body: closedConversationReadBody() }
}

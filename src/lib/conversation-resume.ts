import { withRls } from '@/lib/rls'
import type { AiContextClass, Role } from '@prisma/client'
import { openMessageContent, openMessageStructured } from '@/lib/ai-chat-crypto'
import { CLOSED_STATUSES, isCounselingClosed } from '@/lib/closed-conversation'

/** One turn, unsealed, in the shape the chat UI holds in state. */
export interface ResumableMessage {
  role: 'user' | 'assistant'
  content: string
  structured?: unknown
}

/**
 * Which thread to resume. Pure, so the choice is testable without a database.
 *
 * Context class is filtered, never merely preferred. Everyone shares one
 * assistant and a thread has to say what it is, so resuming a coach's
 * workbench thread into the personal-support screen would put provider notes
 * in front of someone seeking help for their own marriage.
 */
export function pickResumable<T extends { updatedAt: Date; contextClass: string }>(
  conversations: T[],
  contextClass: string
): T | null {
  let best: T | null = null
  for (const c of conversations) {
    if (c.contextClass !== contextClass) continue
    // Strictly greater, so an exact tie keeps the earlier element and the
    // result does not depend on query ordering.
    if (best === null || c.updatedAt > best.updatedAt) best = c
  }
  return best
}

/**
 * What a chat screen renders from.
 *
 * `closed` means the member's counseling is closed (a panic or a safety lock,
 * src/lib/closed-conversation.ts): there is then no id and no history, and the
 * screen shows the crisis screen, whose verification code is the only way back.
 */
export type ResumedConversation =
  | { closed: false; id: string; messages: ResumableMessage[] }
  | { closed: true; id: null; messages: [] }

/**
 * The thread this user should land in, with its history.
 *
 * Creates one when there is nothing to resume, so the chat screen always has
 * an id to send. Without that id the chat route leaves `threadId` null and
 * persists nothing at all -- which is why there was never anything to resume
 * before this existed.
 *
 * Checks closure first and returns nothing at all when closed. This used to
 * ignore status, so every chat page loaded a locked thread's history straight
 * into the page for whoever was holding the phone. The check is here rather
 * than in each page because five pages call this, and a guard each page has
 * to remember is a guard one of them forgets.
 */
export async function resumeConversation(
  userId: string,
  role: Role,
  contextClass: AiContextClass
): Promise<ResumedConversation> {
  if (await isCounselingClosed(userId)) return { closed: true, id: null, messages: [] }

  // ai_conversations and ai_chat_messages are Phase-1 RLS tables (Slice 7);
  // this function's whole contract is "this user's own thread", so every
  // read/write here runs through the restricted app role.
  const existing = await withRls(userId, role, (tx) =>
    tx.aiConversation.findMany({
      // The status filter as well: a thread closed between the check above and
      // this read is not a candidate, so its history cannot ride out on the gap.
      where: { userId, status: { notIn: CLOSED_STATUSES } },
      select: { id: true, updatedAt: true, contextClass: true },
    })
  )

  const chosen = pickResumable(existing, contextClass)

  if (!chosen) {
    const created = await withRls(userId, role, (tx) =>
      tx.aiConversation.create({
        data: { userId, contextClass, principalRoleAtCreation: role },
        select: { id: true },
      })
    )
    return { closed: false, id: created.id, messages: [] }
  }

  const rows = await withRls(userId, role, (tx) =>
    tx.aiChatMessage.findMany({
      where: { conversationId: chosen.id },
      orderBy: { createdAt: 'asc' },
      select: {
        role: true,
        content: true,
        structured: true,
        encryptedContent: true,
        encryptedStructured: true,
      },
    })
  )

  // Unsealed here rather than in the client: the key never leaves the server.
  return {
    closed: false,
    id: chosen.id,
    messages: rows.map((m) => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: openMessageContent(m),
      structured: openMessageStructured(m) ?? undefined,
    })),
  }
}

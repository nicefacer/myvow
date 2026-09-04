import { prisma } from '@/lib/prisma'
import type { AiContextClass, Role } from '@prisma/client'
import { openMessageContent, openMessageStructured } from '@/lib/ai-chat-crypto'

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
 * The thread this user should land in, with its history.
 *
 * Creates one when there is nothing to resume, so the chat screen always has
 * an id to send. Without that id the chat route leaves `threadId` null and
 * persists nothing at all -- which is why there was never anything to resume
 * before this existed.
 */
export async function resumeConversation(
  userId: string,
  role: Role,
  contextClass: AiContextClass
): Promise<{ id: string; messages: ResumableMessage[] }> {
  const existing = await prisma.aiConversation.findMany({
    where: { userId },
    select: { id: true, updatedAt: true, contextClass: true },
  })

  const chosen = pickResumable(existing, contextClass)

  if (!chosen) {
    const created = await prisma.aiConversation.create({
      data: { userId, contextClass, principalRoleAtCreation: role },
      select: { id: true },
    })
    return { id: created.id, messages: [] }
  }

  const rows = await prisma.aiChatMessage.findMany({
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

  // Unsealed here rather than in the client: the key never leaves the server.
  return {
    id: chosen.id,
    messages: rows.map((m) => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: openMessageContent(m),
      structured: openMessageStructured(m) ?? undefined,
    })),
  }
}

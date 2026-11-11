import { openMessageStructured } from '@/lib/ai-chat-crypto'
import { openAgreementSummary } from '@/lib/chatrestore/agreements'

/**
 * What ChatRestore remembers from the member's last conversation.
 *
 * The owner's rule (2026-11-06): ChatRestore remembers previous conversations
 * and asks how things have gone since. The 18 assessment facts already carry
 * the case forward turn to turn (CURRENT ASSESSMENT MEMORY in the chat route);
 * what they do not carry is the conversation itself -- what the member was carrying
 * last time, what they were asked to try, and what they agreed to. This block is
 * that, and rule 10 of the system prompt tells the model to open with it.
 *
 * Read only for a personal-support thread whose owner has a consented case
 * profile, and only on the first message of a new thread. A coach's workbench
 * or staff thread never reaches into anyone's history.
 */

const FIELD_LIMIT = 400
const LIST_LIMIT = 4

export interface PreviousConversation {
  /** When the last assistant turn in that thread was written. */
  at: Date
  situationSummary?: string | null
  nextSteps?: string[] | null
  practicalAssignment?: string | null
  agreements?: string[] | null
}

function clip(text: unknown): string {
  if (typeof text !== 'string') return ''
  const clean = text.replace(/\s+/g, ' ').trim()
  return clean.length > FIELD_LIMIT ? `${clean.slice(0, FIELD_LIMIT - 3)}...` : clean
}

function list(items: unknown): string[] {
  if (!Array.isArray(items)) return []
  return items.map(clip).filter(Boolean).slice(0, LIST_LIMIT)
}

function daysBetween(from: Date, to: Date): number {
  return Math.max(0, Math.floor((to.getTime() - from.getTime()) / 86_400_000))
}

/** The prompt block. Empty when there is nothing worth remembering. */
export function buildPreviousConversationBlock(prev: PreviousConversation | null, now = new Date()): string {
  if (!prev) return ''

  const summary = clip(prev.situationSummary)
  const steps = list(prev.nextSteps)
  const assignment = clip(prev.practicalAssignment)
  const agreed = list(prev.agreements)
  if (!summary && steps.length === 0 && !assignment && agreed.length === 0) return ''

  const days = daysBetween(prev.at, now)
  const when = days === 0 ? 'earlier today' : days === 1 ? 'yesterday' : `${days} days ago`

  const lines = [`PREVIOUS CONVERSATION (${when}):`]
  if (summary) lines.push(`What they were carrying: ${summary}`)
  if (steps.length > 0) lines.push('Next steps you gave:', ...steps.map((s) => `- ${s}`))
  if (assignment) lines.push(`The assignment: ${assignment}`)
  if (agreed.length > 0) lines.push('What they agreed to:', ...agreed.map((a) => `- ${a}`))
  lines.push(
    'This is the first message of a new conversation. Open by asking, warmly and briefly, how things have gone since then.'
  )
  return lines.join('\n')
}

/** The slice of the elevated Prisma client this reads. */
export interface ContinuityStore {
  aiConversation: {
    findFirst(args: unknown): Promise<{
      id: string
      messages: Array<{
        createdAt: Date
        content: string | null
        structured: unknown
        encryptedContent: Uint8Array | null
        encryptedStructured: Uint8Array | null
      }>
    } | null>
  }
  conversationAgreement: {
    findMany(args: unknown): Promise<Array<{ encryptedSummary: Uint8Array }>>
  }
}

/**
 * Loads the member's most recent other personal-support thread that has an
 * assistant reply, and turns it into the block above.
 *
 * Never throws: memory is an enhancement, and a member must still get an
 * answer when it cannot be read.
 */
export async function previousConversationContext(input: {
  db: ContinuityStore
  userId: string
  currentThreadId: string
  now?: Date
}): Promise<string> {
  try {
    const thread = await input.db.aiConversation.findFirst({
      where: {
        userId: input.userId,
        id: { not: input.currentThreadId },
        contextClass: 'PERSONAL_SUPPORT',
        messages: { some: { role: 'assistant' } },
      },
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        messages: {
          where: { role: 'assistant' },
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: {
            createdAt: true,
            content: true,
            structured: true,
            encryptedContent: true,
            encryptedStructured: true,
          },
        },
      },
    })
    const last = thread?.messages[0]
    if (!thread || !last) return ''

    const turn = (openMessageStructured(last as never) ?? {}) as Record<string, unknown>

    const rows = await input.db.conversationAgreement.findMany({
      where: { userId: input.userId, conversationId: thread.id },
      orderBy: { createdAt: 'asc' },
      take: LIST_LIMIT,
      select: { encryptedSummary: true },
    })

    return buildPreviousConversationBlock(
      {
        at: last.createdAt,
        situationSummary: turn.situation_summary as string | undefined,
        nextSteps: turn.next_steps as string[] | undefined,
        practicalAssignment: turn.practical_assignment as string | undefined,
        agreements: rows.map(openAgreementSummary),
      },
      input.now
    )
  } catch (err) {
    console.error('[chat] previous conversation unavailable', err)
    return ''
  }
}

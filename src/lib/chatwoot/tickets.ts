/**
 * Help Center tickets, filed into Chatwoot.
 *
 * A visitor who is not signed in fills in the form on /help/contact; this
 * module turns it into a Chatwoot conversation on the API inbox through
 * Chatwoot's public client API, which needs only the inbox identifier:
 *
 *   1. POST /public/api/v1/inboxes/{inbox}/contacts                   -> source_id
 *   2. POST /public/api/v1/inboxes/{inbox}/contacts/{source_id}/conversations -> id
 *   3. POST .../conversations/{id}/messages                            -> the body
 *
 * Agents then answer it from the Chatwoot dashboard. An API inbox sends
 * nothing itself: Chatwoot posts each reply to the inbox's webhook,
 * /api/help/chatwoot-webhook, which emails it to the visitor
 * (src/lib/chatwoot/webhook.ts). Set-up: deploy/chatwoot/README.md.
 *
 * Signed-in members do not come through here: their tickets live in the
 * in-app queue (src/app/api/support/tickets), where staff can see the plan,
 * the claim a dispute is about, and the rest of the account.
 *
 * `fetchImpl` is injectable so the three calls can be tested without a
 * network.
 */
import { z } from 'zod'
import { TICKET_CATEGORIES } from '@/lib/chatwoot/ticket-categories'
import { chatwootAgentApi, chatwootTicketInbox, type ChatwootAgentApi } from '@/lib/chatwoot/config'

export { TICKET_CATEGORIES }

export const helpTicketSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(254),
  category: z.enum(TICKET_CATEGORIES),
  subject: z.string().trim().min(3).max(200),
  body: z.string().trim().min(10).max(5000),
  /** The Cap token from the form's captcha. */
  captchaToken: z.string().max(4096).optional(),
  /** Honeypot. A person never sees this field; a bot fills it. */
  website: z.string().max(0).optional().or(z.literal('')),
})

export type HelpTicket = z.infer<typeof helpTicketSchema>

export type TicketResult =
  | { ok: true; conversationId: number }
  | { ok: false; reason: 'unconfigured' | 'upstream' }

type FetchLike = typeof fetch

const TIMEOUT_MS = 10_000

async function postJson(
  fetchImpl: FetchLike,
  url: string,
  body: unknown,
  headers: Record<string, string> = {}
): Promise<Record<string, unknown>> {
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`chatwoot ${res.status}`)
  return (await res.json()) as Record<string, unknown>
}

/** A Chatwoot label: lowercase, digits and dashes. */
export function categoryLabel(category: string): string {
  return category
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

async function labelConversation(
  fetchImpl: FetchLike,
  api: ChatwootAgentApi,
  conversationId: number,
  labels: string[]
): Promise<void> {
  try {
    await postJson(
      fetchImpl,
      `${api.baseUrl}/api/v1/accounts/${api.accountId}/conversations/${conversationId}/labels`,
      { labels },
      { api_access_token: api.accessToken }
    )
  } catch {
    // Labels are a convenience. The ticket exists; an agent can label it.
  }
}

export async function fileHelpTicket(
  ticket: HelpTicket,
  {
    env = process.env,
    fetchImpl = fetch,
  }: { env?: NodeJS.ProcessEnv; fetchImpl?: FetchLike } = {}
): Promise<TicketResult> {
  const inbox = chatwootTicketInbox(env)
  if (!inbox) return { ok: false, reason: 'unconfigured' }

  const base = `${inbox.baseUrl}/public/api/v1/inboxes/${encodeURIComponent(inbox.inboxIdentifier)}`

  try {
    const contact = await postJson(fetchImpl, `${base}/contacts`, {
      name: ticket.name,
      email: ticket.email,
      custom_attributes: { source: 'help-center' },
    })
    const sourceId = contact.source_id
    if (typeof sourceId !== 'string' || !sourceId) throw new Error('chatwoot: no source_id')

    const conversation = await postJson(
      fetchImpl,
      `${base}/contacts/${encodeURIComponent(sourceId)}/conversations`,
      { custom_attributes: { category: ticket.category, subject: ticket.subject } }
    )
    const conversationId = conversation.id
    if (typeof conversationId !== 'number') throw new Error('chatwoot: no conversation id')

    await postJson(
      fetchImpl,
      `${base}/contacts/${encodeURIComponent(sourceId)}/conversations/${conversationId}/messages`,
      { content: `Subject: ${ticket.subject}\nCategory: ${ticket.category}\n\n${ticket.body}` }
    )

    const api = chatwootAgentApi(env)
    if (api) {
      await labelConversation(fetchImpl, api, conversationId, [
        'help-center-ticket',
        categoryLabel(ticket.category),
      ])
    }

    return { ok: true, conversationId }
  } catch (err) {
    // Logged by name only: the message can echo a URL with the inbox id, and
    // the ticket body is somebody's account of their problem.
    console.error('[help-ticket] chatwoot call failed', {
      name: err instanceof Error ? err.name : typeof err,
    })
    return { ok: false, reason: 'upstream' }
  }
}

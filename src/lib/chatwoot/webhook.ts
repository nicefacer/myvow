/**
 * Replies to Help Center tickets, delivered by email.
 *
 * Tickets from visitors who are not signed in live in a Chatwoot API inbox
 * (src/lib/chatwoot/tickets.ts). An API inbox does not email anybody: when an
 * agent replies, Chatwoot POSTs the message to the inbox's webhook URL. That
 * URL is /api/help/chatwoot-webhook, which uses this module to decide whether
 * the event is a public agent reply and, if so, emails it to the visitor
 * through MyVow's own mailer.
 *
 * Chatwoot's API-inbox webhook carries no signature, so the URL carries a
 * secret instead (`?token=`), compared in constant time. Without
 * CHATWOOT_WEBHOOK_TOKEN set, every call is refused.
 *
 * Pure apart from the token read, so the parsing is unit-testable.
 */
import { timingSafeEqual } from 'crypto'

export function chatwootWebhookToken(env: NodeJS.ProcessEnv = process.env): string | null {
  const token = env.CHATWOOT_WEBHOOK_TOKEN?.trim()
  return token && token.length >= 24 ? token : null
}

export function webhookTokenMatches(given: string | null, env: NodeJS.ProcessEnv = process.env): boolean {
  const expected = chatwootWebhookToken(env)
  if (!expected || !given) return false
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

export interface TicketReply {
  conversationId: number
  to: string
  name: string | null
  subject: string
  content: string
  agentName: string | null
}

type Obj = Record<string, unknown>

function obj(v: unknown): Obj | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v.trim() : null
}

/**
 * The reply to email, or null when the event is anything else: an incoming
 * message (the visitor's own), a private note, an automated activity line, an
 * event other than message_created, or a payload without a contact email.
 */
export function ticketReplyFrom(payload: unknown): TicketReply | null {
  const p = obj(payload)
  if (!p || p.event !== 'message_created') return null
  if (p.private === true) return null
  // Chatwoot serialises message_type as a string; older versions sent 1.
  if (p.message_type !== 'outgoing' && p.message_type !== 1) return null

  const content = str(p.content)
  const conversation = obj(p.conversation)
  const conversationId = conversation?.id
  if (!content || !conversation || typeof conversationId !== 'number') return null

  const contact = obj(obj(conversation.meta)?.sender) ?? obj(p.contact)
  const to = str(contact?.email)
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return null

  const attrs = obj(conversation.custom_attributes)
  const sender = obj(p.sender)

  return {
    conversationId,
    to,
    name: str(contact?.name),
    subject: str(attrs?.subject) ?? 'Your MyVow support ticket',
    content,
    agentName: str(sender?.available_name) ?? str(sender?.name),
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** The email for a reply: subject, plain text and HTML. */
export function ticketReplyEmail(reply: TicketReply, supportEmail: string): { subject: string; text: string; html: string } {
  const ref = `#${reply.conversationId}`
  const subject = `Re: ${reply.subject} [MyVow support ${ref}]`
  const greeting = reply.name ? `Hello ${reply.name},` : 'Hello,'
  const signoff = reply.agentName ? `${reply.agentName}\nMyVow Support` : 'MyVow Support'
  const footer = `To reply, answer this email or write to ${supportEmail} and mention ${ref}. MyVow support is not an emergency service: if you are in danger, call 911, or call or text 988.`
  const text = `${greeting}\n\n${reply.content}\n\n${signoff}\n\n--\n${footer}`
  const html = [
    `<p>${escapeHtml(greeting)}</p>`,
    `<p>${escapeHtml(reply.content).replace(/\n/g, '<br>')}</p>`,
    `<p>${escapeHtml(signoff).replace(/\n/g, '<br>')}</p>`,
    `<hr><p style="color:#64748b;font-size:12px">${escapeHtml(footer)}</p>`,
  ].join('\n')
  return { subject, text, html }
}

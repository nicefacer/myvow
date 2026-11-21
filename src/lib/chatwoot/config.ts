/**
 * Chatwoot: the open-source support inbox behind the Myvow Help Center.
 *
 * MyVow runs its own Chatwoot instance (deploy/chatwoot) and every support
 * channel lands in it as an inbox: the website live-chat widget, the support
 * mailbox, a WhatsApp Business number, a Telegram bot, and an API inbox that
 * receives tickets submitted from /help/contact by people who are not signed
 * in. Agents answer all of them from one place.
 *
 * Every value here comes from the environment and is optional. A channel that
 * is not configured is not shown -- the Help Center never prints a WhatsApp
 * number or a Telegram handle that nobody set, for the same reason
 * src/lib/company.ts refuses to invent a phone number. Nothing in this file is
 * a guess.
 *
 * Server-only values (the HMAC token, the API access token) are read here and
 * never sent to a browser. The widget token is public by design -- Chatwoot
 * prints it in the embed snippet -- but it is still served from
 * /api/support/live-chat rather than inlined at build time, so the audience
 * rule below can decide who receives it.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { COMPANY } from '@/lib/company'

type Env = NodeJS.ProcessEnv

/**
 * The instance origin, e.g. `https://chat.myvow.online`, without a trailing
 * slash. https only, except plain http on localhost for development. Anything
 * else is refused, because this origin is added to the Content Security Policy
 * and a malformed value must not widen it.
 */
export function chatwootOrigin(env: Env = process.env): string | null {
  const raw = env.CHATWOOT_BASE_URL?.trim()
  if (!raw) return null
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.username || url.password) return null
  const isLocal = url.hostname === 'localhost' || url.hostname.endsWith('.localhost')
  if (url.protocol !== 'https:' && !(isLocal && url.protocol === 'http:')) return null
  return url.origin
}

/**
 * The CSP sources the widget needs on a MyVow page: the instance origin (for
 * the SDK, its iframe and its images) and the matching websocket origin (the
 * widget's live updates run over ActionCable). Empty when unconfigured, so the
 * policy is exactly what it was before Chatwoot existed.
 */
export function chatwootCspSources(env: Env = process.env): { http: string[]; socket: string[] } {
  const origin = chatwootOrigin(env)
  if (!origin) return { http: [], socket: [] }
  const socket = origin.replace(/^http/, 'ws')
  return { http: [origin], socket: [socket] }
}

/** Website-widget token: the "Website" inbox in Chatwoot, Settings > Inboxes. */
const TOKEN = /^[A-Za-z0-9_-]{8,64}$/

export interface ChatwootWidgetConfig {
  baseUrl: string
  websiteToken: string
}

export function chatwootWidgetConfig(env: Env = process.env): ChatwootWidgetConfig | null {
  const baseUrl = chatwootOrigin(env)
  const websiteToken = env.CHATWOOT_WEBSITE_TOKEN?.trim()
  if (!baseUrl || !websiteToken || !TOKEN.test(websiteToken)) return null
  return { baseUrl, websiteToken }
}

/**
 * The Website inbox's HMAC token (Inbox settings > Configuration > Identity
 * validation). With it set, a signed-in member's conversation is tied to their
 * account and cannot be impersonated by someone who copies their user id.
 */
export function chatwootHmacToken(env: Env = process.env): string | null {
  const token = env.CHATWOOT_WEBSITE_HMAC_TOKEN?.trim()
  return token ? token : null
}

/**
 * The API inbox that receives Help Center tickets from visitors who are not
 * signed in. Its identifier is shown in Chatwoot under the API inbox's
 * settings; the public client API needs no secret beyond it.
 */
export interface ChatwootTicketInbox {
  baseUrl: string
  inboxIdentifier: string
}

export function chatwootTicketInbox(env: Env = process.env): ChatwootTicketInbox | null {
  const baseUrl = chatwootOrigin(env)
  const inboxIdentifier = env.CHATWOOT_TICKET_INBOX_IDENTIFIER?.trim()
  if (!baseUrl || !inboxIdentifier || !TOKEN.test(inboxIdentifier)) return null
  return { baseUrl, inboxIdentifier }
}

/**
 * Optional agent credentials, used for one thing only: labelling a new Help
 * Center ticket with its category so it lands in the right team's view. A
 * ticket is created without them; it simply arrives unlabelled.
 */
export interface ChatwootAgentApi {
  baseUrl: string
  accountId: string
  accessToken: string
}

export function chatwootAgentApi(env: Env = process.env): ChatwootAgentApi | null {
  const baseUrl = chatwootOrigin(env)
  const accountId = env.CHATWOOT_ACCOUNT_ID?.trim()
  const accessToken = env.CHATWOOT_API_ACCESS_TOKEN?.trim()
  if (!baseUrl || !accountId || !/^\d+$/.test(accountId) || !accessToken) return null
  return { baseUrl, accountId, accessToken }
}

/**
 * Who may open live chat.
 *
 * `paid` (the default) follows the plan matrix in src/lib/plans.ts, where live
 * chat with a human is the `support.livechat` feature: Covenant Stander and
 * Miracle Mirror. `everyone` opens it to free members and to visitors who are
 * not signed in as well -- useful before launch, when the queue is short. The
 * matrix is the source of truth; this is the one sanctioned override and it is
 * read in exactly one place (src/lib/chatwoot/live-chat.ts).
 */
export type LiveChatAudience = 'paid' | 'everyone'

export function liveChatAudience(env: Env = process.env): LiveChatAudience {
  return env.CHATWOOT_LIVE_CHAT_AUDIENCE?.trim().toLowerCase() === 'everyone' ? 'everyone' : 'paid'
}

// ---------------------------------------------------------------------------
// Support channels, as the Help Center lists them.
// ---------------------------------------------------------------------------

export type SupportChannelId = 'livechat' | 'ticket' | 'email' | 'whatsapp' | 'telegram'

export interface SupportChannel {
  id: SupportChannelId
  label: string
  /** Where the channel opens. Null for live chat, which opens in-page. */
  href: string | null
  /** What a visitor sees next to it, e.g. the address or the handle. */
  display: string
  description: string
}

/**
 * A WhatsApp Business number in E.164 (`+15304471922`). wa.me takes digits
 * only. Anything that is not 8-15 digits after an optional plus is refused.
 */
export function whatsappNumber(env: Env = process.env): { e164: string; digits: string } | null {
  const raw = env.SUPPORT_WHATSAPP_NUMBER?.trim()
  if (!raw) return null
  const digits = raw.replace(/[\s()-]/g, '').replace(/^\+/, '')
  if (!/^\d{8,15}$/.test(digits)) return null
  return { e164: `+${digits}`, digits }
}

/** A Telegram bot or channel username, with or without the leading @. */
export function telegramHandle(env: Env = process.env): string | null {
  const raw = env.SUPPORT_TELEGRAM_USERNAME?.trim().replace(/^@/, '')
  if (!raw) return null
  // Telegram usernames: 5-32 characters, letters, digits and underscores.
  return /^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(raw) ? raw : null
}

/**
 * The mailbox Chatwoot's Email inbox forwards from. Defaults to the company
 * support address, which already exists and is pinned by a test.
 */
export function supportEmail(env: Env = process.env): string {
  const raw = env.SUPPORT_EMAIL?.trim()
  return raw && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw) ? raw : COMPANY.supportEmail
}

/** Every channel that is configured on this deployment, in the order to try them. */
export function supportChannels(env: Env = process.env): SupportChannel[] {
  const channels: SupportChannel[] = []

  if (chatwootWidgetConfig(env)) {
    channels.push({
      id: 'livechat',
      label: 'Live chat',
      href: null,
      display: 'Chat in this window',
      description:
        liveChatAudience(env) === 'everyone'
          ? 'Talk to the MyVow support team in real time. If nobody is online, leave a message and we reply by email.'
          : 'Talk to the MyVow support team in real time. Included with Covenant Stander and Miracle Mirror.',
    })
  }

  if (chatwootTicketInbox(env)) {
    channels.push({
      id: 'ticket',
      label: 'Submit a ticket',
      href: '#ticket',
      display: 'Form below',
      description: 'Describe the problem once and follow it by email. Best for anything that needs investigating.',
    })
  }

  const email = supportEmail(env)
  channels.push({
    id: 'email',
    label: 'Email',
    href: `mailto:${email}`,
    display: email,
    description: 'Write to us from any mail app. Every email becomes a tracked conversation.',
  })

  const wa = whatsappNumber(env)
  if (wa) {
    channels.push({
      id: 'whatsapp',
      label: 'WhatsApp',
      href: `https://wa.me/${wa.digits}`,
      display: wa.e164,
      description: 'Message our WhatsApp Business number. Replies come from the same number.',
    })
  }

  const tg = telegramHandle(env)
  if (tg) {
    channels.push({
      id: 'telegram',
      label: 'Telegram',
      href: `https://t.me/${tg}`,
      display: `@${tg}`,
      description: 'Start a chat with our Telegram bot and press Start. Replies arrive in the same chat.',
    })
  }

  return channels
}

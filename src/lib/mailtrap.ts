/**
 * Mailtrap: how MyVow sends email, and where its marketing contacts live.
 *
 * Two sending streams, one token. Mailtrap keeps them apart on purpose and
 * requires the bulk stream for anything marketing or promotional: separate
 * sending reputation, separate suppression lists, and List-Unsubscribe headers
 * plus an unsubscribe footer added automatically on bulk.
 *
 *   transactional  sign-in codes, verification, receipts, notifications
 *   bulk           announcements and newsletters
 *
 * Configuration, all from the environment (never from the source):
 *
 *   MAILTRAP_API_TOKEN           required. Settings -> API Tokens. Secret.
 *   EMAIL_FROM                   required in practice. "MyVow <hello@your-verified-domain>".
 *                                Must be on a domain Mailtrap shows as Verified.
 *   MARKETING_EMAIL_FROM         optional. Sender for the bulk stream; defaults to EMAIL_FROM.
 *   MAILTRAP_ACCOUNT_ID          needed for the subscribe form (Contacts API).
 *   MAILTRAP_NEWSLETTER_LIST_ID  the contact list confirmed subscribers join.
 *   MAILTRAP_USE_SANDBOX=true    optional. Everything goes to a test inbox
 *   MAILTRAP_INBOX_ID            instead of real people; the inbox id is required then.
 *
 * When MAILTRAP_API_TOKEN is unset nothing here is used, and src/lib/email.ts
 * falls back to SMTP as before, so turning Mailtrap on is a deploy, not a code
 * change, and turning it off again is too.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { MailtrapClient } from 'mailtrap'

export type MailStream = 'transactional' | 'bulk'

export interface MailAddress {
  email: string
  name?: string
}

function env(name: string): string | undefined {
  const value = process.env[name]?.trim()
  return value ? value : undefined
}

function positiveInt(name: string): number | undefined {
  const raw = env(name)
  if (!raw) return undefined
  const n = Number(raw)
  return Number.isInteger(n) && n > 0 ? n : undefined
}

export function mailtrapEnabled(): boolean {
  return Boolean(env('MAILTRAP_API_TOKEN'))
}

function sandbox(): { sandbox: boolean; testInboxId?: number } {
  if (env('MAILTRAP_USE_SANDBOX')?.toLowerCase() !== 'true') return { sandbox: false }
  const testInboxId = positiveInt('MAILTRAP_INBOX_ID')
  if (!testInboxId) throw new Error('MAILTRAP_USE_SANDBOX is true but MAILTRAP_INBOX_ID is not a valid inbox id')
  return { sandbox: true, testInboxId }
}

// Memoised per stream and per token, so a token rotated at runtime (tests,
// a reloaded env) is picked up rather than served from a stale client.
const clients = new Map<string, MailtrapClient>()

/** The client for a stream, or null when Mailtrap is not configured. */
export function mailtrapClient(stream: MailStream = 'transactional'): MailtrapClient | null {
  const token = env('MAILTRAP_API_TOKEN')
  if (!token) return null
  const sb = sandbox()
  // The sandbox has no bulk stream: everything goes to the one test inbox.
  const bulk = stream === 'bulk' && !sb.sandbox
  const key = `${bulk ? 'bulk' : 'tx'}:${sb.sandbox ? sb.testInboxId : 'live'}:${token}`
  let client = clients.get(key)
  if (!client) {
    client = new MailtrapClient({
      token,
      bulk,
      ...sb,
      accountId: positiveInt('MAILTRAP_ACCOUNT_ID'),
    })
    clients.set(key, client)
  }
  return client
}

/**
 * "MyVow <hello@example.com>" -> { name: 'MyVow', email: 'hello@example.com' }.
 * A bare address comes back with no name. The project has always written
 * senders in the display-name form (EMAIL_FROM), and Mailtrap wants an object.
 */
export function parseAddress(value: string): MailAddress {
  const match = /^\s*"?([^"<]*?)"?\s*<\s*([^>\s]+@[^>\s]+)\s*>\s*$/.exec(value)
  if (match) {
    const name = match[1].trim()
    return name ? { name, email: match[2] } : { email: match[2] }
  }
  return { email: value.trim() }
}

/** The sender for a stream: MARKETING_EMAIL_FROM on bulk when set, otherwise the given default. */
export function senderFor(stream: MailStream, fallback: string): MailAddress {
  const marketing = stream === 'bulk' ? env('MARKETING_EMAIL_FROM') : undefined
  return parseAddress(marketing ?? fallback)
}

export function newsletterListId(): number | undefined {
  return positiveInt('MAILTRAP_NEWSLETTER_LIST_ID')
}

/** Whether the subscribe form can actually add anyone to a list. */
export function newsletterConfigured(): boolean {
  return mailtrapEnabled() && Boolean(positiveInt('MAILTRAP_ACCOUNT_ID')) && Boolean(newsletterListId())
}

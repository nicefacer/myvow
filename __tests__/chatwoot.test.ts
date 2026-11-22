/**
 * @jest-environment node
 *
 * The Chatwoot integration behind the Myvow Help Center (src/lib/chatwoot):
 * configuration parsing, which channels are shown, identity validation, who
 * may open live chat, and filing a ticket through the public client API.
 */
import { createHmac } from 'crypto'
import {
  chatwootCspSources,
  chatwootOrigin,
  chatwootWidgetConfig,
  supportChannels,
  telegramHandle,
  whatsappNumber,
} from '@/lib/chatwoot/config'
import { chatwootIdentifierHash } from '@/lib/chatwoot/identity'
import { liveChatSessionFor, type LiveChatViewer } from '@/lib/chatwoot/live-chat'
import { ticketReplyEmail, ticketReplyFrom, webhookTokenMatches } from '@/lib/chatwoot/webhook'
import { categoryLabel, fileHelpTicket, helpTicketSchema, type HelpTicket } from '@/lib/chatwoot/tickets'

const env = (vars: Record<string, string>) => vars as unknown as NodeJS.ProcessEnv

const BASE = { CHATWOOT_BASE_URL: 'https://chat.myvow.online' }
const WIDGET = { ...BASE, CHATWOOT_WEBSITE_TOKEN: 'abcDEF123456' }

describe('chatwootOrigin', () => {
  it('accepts https and drops any path', () => {
    expect(chatwootOrigin(env({ CHATWOOT_BASE_URL: 'https://chat.myvow.online/app/' }))).toBe('https://chat.myvow.online')
  })
  it('accepts plain http only on localhost', () => {
    expect(chatwootOrigin(env({ CHATWOOT_BASE_URL: 'http://localhost:3000' }))).toBe('http://localhost:3000')
    expect(chatwootOrigin(env({ CHATWOOT_BASE_URL: 'http://chat.myvow.online' }))).toBeNull()
  })
  it('refuses garbage, credentials and other schemes', () => {
    for (const bad of ['not a url', 'javascript:alert(1)', 'https://u:p@chat.myvow.online', 'ftp://chat.myvow.online']) {
      expect(chatwootOrigin(env({ CHATWOOT_BASE_URL: bad }))).toBeNull()
    }
    expect(chatwootOrigin(env({}))).toBeNull()
  })
  it('gives the CSP the http and websocket origins, or nothing', () => {
    expect(chatwootCspSources(env(BASE))).toEqual({
      http: ['https://chat.myvow.online'],
      socket: ['wss://chat.myvow.online'],
    })
    expect(chatwootCspSources(env({}))).toEqual({ http: [], socket: [] })
  })
})

describe('chatwootWidgetConfig', () => {
  it('needs both the origin and a well-formed token', () => {
    expect(chatwootWidgetConfig(env(WIDGET))).toEqual({ baseUrl: 'https://chat.myvow.online', websiteToken: 'abcDEF123456' })
    expect(chatwootWidgetConfig(env(BASE))).toBeNull()
    expect(chatwootWidgetConfig(env({ ...BASE, CHATWOOT_WEBSITE_TOKEN: 'bad token"><script>' }))).toBeNull()
  })
})

describe('supportChannels', () => {
  it('always offers email, defaulting to the company support address', () => {
    const channels = supportChannels(env({}))
    expect(channels.map((c) => c.id)).toEqual(['email'])
    expect(channels[0].href).toBe('mailto:support@myvow.online')
  })

  it('shows every channel that is configured, in order', () => {
    const channels = supportChannels(
      env({
        ...WIDGET,
        CHATWOOT_TICKET_INBOX_IDENTIFIER: 'inboxIdent123',
        SUPPORT_WHATSAPP_NUMBER: '+1 (530) 447-1922',
        SUPPORT_TELEGRAM_USERNAME: '@MyVowSupportBot',
      })
    )
    expect(channels.map((c) => c.id)).toEqual(['livechat', 'ticket', 'email', 'whatsapp', 'telegram'])
    expect(channels.find((c) => c.id === 'whatsapp')?.href).toBe('https://wa.me/15304471922')
    expect(channels.find((c) => c.id === 'telegram')?.href).toBe('https://t.me/MyVowSupportBot')
  })

  it('never prints a malformed number or handle', () => {
    expect(whatsappNumber(env({ SUPPORT_WHATSAPP_NUMBER: '555-CALL-NOW' }))).toBeNull()
    expect(whatsappNumber(env({ SUPPORT_WHATSAPP_NUMBER: '123' }))).toBeNull()
    expect(telegramHandle(env({ SUPPORT_TELEGRAM_USERNAME: 'ab' }))).toBeNull()
    expect(telegramHandle(env({ SUPPORT_TELEGRAM_USERNAME: 'has space' }))).toBeNull()
  })
})

describe('identity validation', () => {
  it('is HMAC-SHA256 of the identifier, hex encoded', () => {
    const expected = createHmac('sha256', 'secret').update('user_1').digest('hex')
    expect(chatwootIdentifierHash('user_1', 'secret')).toBe(expected)
    expect(expected).toMatch(/^[0-9a-f]{64}$/)
  })
})

describe('liveChatSessionFor', () => {
  const member = (plan: LiveChatViewer['plan']): LiveChatViewer => ({
    id: 'cuid_member',
    email: 'member@example.invalid',
    displayName: 'Grace',
    plan,
  })

  it('is unavailable when the widget is not configured', () => {
    expect(liveChatSessionFor(member('MIRACLE'), env({}))).toMatchObject({ available: false, reason: 'unconfigured' })
  })

  it('follows the support.livechat plan gate by default', () => {
    expect(liveChatSessionFor(null, env(WIDGET))).toMatchObject({ available: false, reason: 'signin' })
    expect(liveChatSessionFor(member('FREE'), env(WIDGET))).toMatchObject({ available: false, reason: 'plan' })
    expect(liveChatSessionFor(member('STANDER'), env(WIDGET))).toMatchObject({ available: true })
  })

  it('opens to everyone when the audience is widened', () => {
    const open = env({ ...WIDGET, CHATWOOT_LIVE_CHAT_AUDIENCE: 'everyone' })
    const guest = liveChatSessionFor(null, open)
    expect(guest).toMatchObject({ available: true })
    expect('user' in guest && guest.user).toBeFalsy()
    expect(liveChatSessionFor(member('FREE'), open)).toMatchObject({ available: true })
  })

  it('identifies a member by id, with an HMAC when the token is set, never leaking the token', () => {
    const session = liveChatSessionFor(member('MIRACLE'), env({ ...WIDGET, CHATWOOT_WEBSITE_HMAC_TOKEN: 'hmac-secret' }))
    if (!session.available) throw new Error('expected available')
    expect(session.user).toEqual({
      identifier: 'cuid_member',
      identifierHash: chatwootIdentifierHash('cuid_member', 'hmac-secret'),
      name: 'Grace',
      email: 'member@example.invalid',
      plan: 'Miracle Mirror',
    })
    expect(JSON.stringify(session)).not.toContain('hmac-secret')
  })

  it('omits the hash when no HMAC token is configured, and falls back to the email name', () => {
    const session = liveChatSessionFor({ ...member('STANDER'), displayName: null }, env(WIDGET))
    if (!session.available) throw new Error('expected available')
    expect(session.user?.identifierHash).toBeUndefined()
    expect(session.user?.name).toBe('member')
  })
})

describe('Help Center tickets', () => {
  const ticket: HelpTicket = {
    name: 'Ruth',
    email: 'ruth@example.invalid',
    category: 'Billing and plans',
    subject: 'Charged twice',
    body: 'I was charged twice for Covenant Stander this month.',
  }
  const TICKETS = { ...BASE, CHATWOOT_TICKET_INBOX_IDENTIFIER: 'inboxIdent123' }

  function fakeFetch(responses: unknown[], status = 200) {
    const calls: { url: string; body: unknown; headers: Record<string, string> }[] = []
    const impl = jest.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init.body)), headers: init.headers as Record<string, string> })
      const next = responses.shift() ?? {}
      return new Response(JSON.stringify(next), { status })
    })
    return { impl: impl as unknown as typeof fetch, calls }
  }

  it('validates the form, including the honeypot', () => {
    expect(helpTicketSchema.safeParse(ticket).success).toBe(true)
    expect(helpTicketSchema.safeParse({ ...ticket, email: 'nope' }).success).toBe(false)
    expect(helpTicketSchema.safeParse({ ...ticket, category: 'Made up' }).success).toBe(false)
    expect(helpTicketSchema.safeParse({ ...ticket, website: 'http://spam' }).success).toBe(false)
  })

  it('reports unconfigured without calling out', async () => {
    const { impl, calls } = fakeFetch([])
    await expect(fileHelpTicket(ticket, { env: env(BASE), fetchImpl: impl })).resolves.toEqual({
      ok: false,
      reason: 'unconfigured',
    })
    expect(calls).toHaveLength(0)
  })

  it('creates the contact, the conversation and the message on the API inbox', async () => {
    const { impl, calls } = fakeFetch([{ source_id: 'src-1' }, { id: 42 }, { id: 7 }])
    const result = await fileHelpTicket(ticket, { env: env(TICKETS), fetchImpl: impl })
    expect(result).toEqual({ ok: true, conversationId: 42 })

    const base = 'https://chat.myvow.online/public/api/v1/inboxes/inboxIdent123'
    expect(calls.map((c) => c.url)).toEqual([
      `${base}/contacts`,
      `${base}/contacts/src-1/conversations`,
      `${base}/contacts/src-1/conversations/42/messages`,
    ])
    expect(calls[0].body).toMatchObject({ name: 'Ruth', email: 'ruth@example.invalid' })
    expect((calls[2].body as { content: string }).content).toContain('Charged twice')
  })

  it('labels the conversation when agent credentials are set', async () => {
    const { impl, calls } = fakeFetch([{ source_id: 'src-1' }, { id: 42 }, { id: 7 }, {}])
    await fileHelpTicket(ticket, {
      env: env({ ...TICKETS, CHATWOOT_ACCOUNT_ID: '1', CHATWOOT_API_ACCESS_TOKEN: 'agent-token' }),
      fetchImpl: impl,
    })
    expect(calls[3].url).toBe('https://chat.myvow.online/api/v1/accounts/1/conversations/42/labels')
    expect(calls[3].headers.api_access_token).toBe('agent-token')
    expect(calls[3].body).toEqual({ labels: ['help-center-ticket', 'billing-and-plans'] })
  })

  it('reports an upstream failure rather than throwing', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {})
    const { impl } = fakeFetch([{}], 500)
    await expect(fileHelpTicket(ticket, { env: env(TICKETS), fetchImpl: impl })).resolves.toEqual({
      ok: false,
      reason: 'upstream',
    })
    spy.mockRestore()
  })

  it('makes Chatwoot-safe labels', () => {
    expect(categoryLabel('Orders, refunds and claims')).toBe('orders-refunds-and-claims')
  })
})

describe('ticket reply webhook', () => {
  const outgoing = {
    event: 'message_created',
    message_type: 'outgoing',
    private: false,
    content: 'We have refunded the duplicate charge.\nIt will arrive in 5-10 business days.',
    sender: { available_name: 'Esther' },
    conversation: {
      id: 42,
      custom_attributes: { subject: 'Charged twice' },
      meta: { sender: { email: 'ruth@example.invalid', name: 'Ruth' } },
    },
  }

  it('turns a public agent reply into an email', () => {
    const reply = ticketReplyFrom(outgoing)
    expect(reply).toEqual({
      conversationId: 42,
      to: 'ruth@example.invalid',
      name: 'Ruth',
      subject: 'Charged twice',
      content: outgoing.content,
      agentName: 'Esther',
    })
    const mail = ticketReplyEmail(reply!, 'support@myvow.online')
    expect(mail.subject).toBe('Re: Charged twice [MyVow support #42]')
    expect(mail.text).toContain('Hello Ruth,')
    expect(mail.html).toContain('arrive in 5-10 business days')
  })

  it('ignores incoming messages, private notes, other events and contacts without email', () => {
    expect(ticketReplyFrom({ ...outgoing, message_type: 'incoming' })).toBeNull()
    expect(ticketReplyFrom({ ...outgoing, private: true })).toBeNull()
    expect(ticketReplyFrom({ ...outgoing, event: 'conversation_created' })).toBeNull()
    expect(
      ticketReplyFrom({ ...outgoing, conversation: { ...outgoing.conversation, meta: { sender: { name: 'x' } } } })
    ).toBeNull()
    expect(ticketReplyFrom('nonsense')).toBeNull()
  })

  it('escapes HTML in the reply', () => {
    const reply = ticketReplyFrom({ ...outgoing, content: '<script>alert(1)</script>' })!
    expect(ticketReplyEmail(reply, 'support@myvow.online').html).not.toContain('<script>')
  })

  it('refuses every call until a long enough token is set, then compares exactly', () => {
    const token = 'a'.repeat(32)
    expect(webhookTokenMatches(token, env({}))).toBe(false)
    expect(webhookTokenMatches('short', env({ CHATWOOT_WEBHOOK_TOKEN: 'short' }))).toBe(false)
    expect(webhookTokenMatches(token, env({ CHATWOOT_WEBHOOK_TOKEN: token }))).toBe(true)
    expect(webhookTokenMatches(`${token}x`, env({ CHATWOOT_WEBHOOK_TOKEN: token }))).toBe(false)
    expect(webhookTokenMatches(null, env({ CHATWOOT_WEBHOOK_TOKEN: token }))).toBe(false)
  })
})

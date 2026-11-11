'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { MessageCircle, Send } from 'lucide-react'
import { usualReplyLine } from '@/lib/presence/format'
import { OfferCard, parseOffer, type OfferView } from './OfferCard'

/**
 * The storefront enquiry box.
 *
 * Chat sits ahead of booking on purpose: it is the step through which a coach
 * closes a client. This is an enquiry box, not a messenger -- no attachments,
 * no typing indicators, no read receipts. A coach can send a priced offer into
 * the thread (slice 22b-2); it renders as an OfferCard in sequence.
 */

const CTA_COPY = 'Chat with your coach before booking a session.'
const POLL_MS = 20_000
const MAX_BODY = 5000

interface ChatMessage {
  id: string
  body: string
  senderId: string
  createdAt: string
  /** Set on an OFFER message: the card it carries. */
  offer: OfferView | null
}

/** Union by id (the fetched copy wins), oldest first. Never drops a message. */
function mergeMessages(current: ChatMessage[], fetched: ChatMessage[]): ChatMessage[] {
  const byId = new Map<string, ChatMessage>()
  for (const m of current) byId.set(m.id, m)
  for (const m of fetched) byId.set(m.id, m)
  return Array.from(byId.values()).sort((a, b) =>
    a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0
  )
}

/** Read one thread entry from untrusted JSON; null when it is not a usable message. */
function parseMessage(raw: unknown): ChatMessage | null {
  if (typeof raw !== 'object' || raw === null) return null
  const m = raw as Record<string, unknown>
  if (typeof m.id !== 'string' || typeof m.body !== 'string') return null
  return {
    id: m.id,
    body: m.body,
    senderId: typeof m.senderId === 'string' ? m.senderId : '',
    createdAt: typeof m.createdAt === 'string' ? m.createdAt : '',
    offer: m.kind === 'OFFER' ? parseOffer(m.offer) : null,
  }
}

interface Props {
  handle: string
  coachName: string
  /** The coach's own user id, to tell her messages from the buyer's. */
  coachUserId: string
  /** True when the coach wrote her own heading, which then leads the section. */
  hasHeading: boolean
  online: boolean
  responseMinutes: number | null
  signedIn: boolean
  /** Where this storefront is mounted, so sign-in returns the visitor to it. */
  returnPath: string
}

/** Presence shows only what is known; an absent number stays absent. */
function presenceLine(online: boolean, responseMinutes: number | null): string | null {
  if (online) return 'Online now'
  if (responseMinutes != null) return usualReplyLine(responseMinutes)
  return null
}

export function StorefrontChat({
  handle,
  coachName,
  coachUserId,
  hasHeading,
  online,
  responseMinutes,
  signedIn,
  returnPath,
}: Props) {
  const presence = presenceLine(online, responseMinutes)

  if (!signedIn) {
    return (
      <div>
        <Link
          href={`/auth/c/login?callbackUrl=${encodeURIComponent(returnPath)}`}
          data-track="cta:chat-sign-in"
          className="inline-flex items-center gap-2 rounded-full bg-mv-plum px-5 py-2.5 text-sm font-semibold text-white hover:opacity-90"
        >
          <MessageCircle className="w-4 h-4" aria-hidden="true" />
          {CTA_COPY}
        </Link>
        {presence && <p className="mt-3 text-sm text-mv-ink/65">{presence}</p>}
      </div>
    )
  }

  return (
    <SignedInChat
      handle={handle}
      coachName={coachName}
      coachUserId={coachUserId}
      hasHeading={hasHeading}
      initialOnline={online}
      responseMinutes={responseMinutes}
    />
  )
}

function SignedInChat({
  handle,
  coachName,
  coachUserId,
  hasHeading,
  initialOnline,
  responseMinutes,
}: {
  handle: string
  coachName: string
  coachUserId: string
  hasHeading: boolean
  initialOnline: boolean
  responseMinutes: number | null
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [draft, setDraft] = useState('')
  const [sendError, setSendError] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  // Seeded from the server render, then kept fresh by every poll.
  const [online, setOnline] = useState(initialOnline)
  const endpoint = `/api/coach/chat/${encodeURIComponent(handle)}`
  const listRef = useRef<HTMLUListElement | null>(null)
  const presence = presenceLine(online, responseMinutes)

  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const res = await fetch(endpoint, { signal, cache: 'no-store' })
        const data = await res.json().catch(() => null)
        if (!res.ok) {
          setLoadError(data?.error ?? 'Could not load your conversation.')
          return
        }
        setLoadError(null)
        if (typeof data?.coachOnline === 'boolean') setOnline(data.coachOnline)
        const fetched: ChatMessage[] = Array.isArray(data?.messages)
          ? (data.messages as unknown[])
              .map(parseMessage)
              .filter((m: ChatMessage | null): m is ChatMessage => m !== null)
          : []
        // Merge rather than replace: a poll that began before a send must not
        // wipe the message the buyer just sent.
        setMessages((current) => mergeMessages(current, fetched))
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return
        setLoadError('Could not load your conversation.')
      }
    },
    [endpoint]
  )

  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal)
    const timer = setInterval(() => void load(controller.signal), POLL_MS)
    return () => {
      clearInterval(timer)
      controller.abort()
    }
  }, [load])

  // Keep the newest message visible inside the list itself. Setting scrollTop
  // (not scrollIntoView) means the public page never scrolls on its own.
  useEffect(() => {
    if (messages.length === 0) return
    const list = listRef.current
    if (list) list.scrollTop = list.scrollHeight
  }, [messages.length])

  async function send(event: React.FormEvent) {
    event.preventDefault()
    const body = draft.trim()
    if (!body || sending) return
    setSending(true)
    setSendError(null)
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        // Never swallow a failed send: the draft stays so nothing is lost.
        setSendError(data?.error ?? 'Your message was not sent. Please try again.')
        return
      }
      // Only after a 2xx does the message join the thread.
      setDraft('')
      // The route returns an id only, so show what the buyer typed, then let
      // the refetch replace it with the stored copy.
      const sentId: unknown = data?.message?.id
      if (typeof sentId === 'string') {
        const local: ChatMessage = {
          id: sentId,
          body,
          senderId: '',
          createdAt: new Date().toISOString(),
          offer: null,
        }
        setMessages((current) => mergeMessages(current, [local]))
      }
      await load()
    } catch {
      setSendError('Your message was not sent. Please check your connection and try again.')
    } finally {
      setSending(false)
    }
  }

  return (
    <div>
      {!hasHeading && (
        <h2 className="font-serif text-xl font-semibold text-mv-plum mb-1">{CTA_COPY}</h2>
      )}
      {presence && <p className="text-sm text-mv-ink/65 mb-3">{presence}</p>}

      {messages.length > 0 && (
        <ul
          ref={listRef}
          className="my-4 max-h-96 overflow-y-auto space-y-2"
          aria-label={`Conversation with ${coachName}`}
        >
          {messages.map((m) => {
            const fromCoach = m.senderId === coachUserId
            if (m.offer) {
              return (
                <li key={m.id} className="mr-8">
                  <p className="text-xs text-mv-ink/65 mb-0.5">{coachName} sent an offer</p>
                  <OfferCard offer={m.offer} viewer="buyer" onChanged={() => void load()} />
                </li>
              )
            }
            return (
              <li key={m.id} className={fromCoach ? 'mr-8' : 'ml-8 text-right'}>
                <p className="text-xs text-mv-ink/65 mb-0.5">{fromCoach ? coachName : 'You'}</p>
                <p
                  className={`inline-block rounded-xl px-3 py-2 text-sm text-left whitespace-pre-line ${
                    fromCoach ? 'bg-mv-mist-soft text-mv-ink/80' : 'bg-mv-plum/10 text-mv-plum'
                  }`}
                >
                  {m.body}
                </p>
              </li>
            )
          })}
        </ul>
      )}

      <form onSubmit={send} className="mt-3">
        <label htmlFor="storefront-chat-body" className="sr-only">
          Message {coachName}
        </label>
        <textarea
          id="storefront-chat-body"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={MAX_BODY}
          rows={3}
          placeholder={`Write to ${coachName}`}
          className="w-full rounded-xl border border-mv-plum/15 px-3 py-2 text-sm text-mv-ink focus:outline-none focus:ring-2 focus:ring-mv-plum/30"
        />
        <div className="mt-2 flex items-center justify-between gap-3">
          <div role="alert" className="text-sm text-red-700">
            {sendError ?? loadError}
          </div>
          <button
            type="submit"
            data-track="cta:chat-send"
            disabled={sending || draft.trim().length === 0}
            className="inline-flex items-center gap-2 rounded-full bg-mv-plum px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            <Send className="w-4 h-4" aria-hidden="true" />
            {sending ? 'Sending' : 'Send'}
          </button>
        </div>
      </form>
    </div>
  )
}

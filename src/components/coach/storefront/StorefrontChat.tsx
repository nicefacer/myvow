'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { MessageCircle, Send } from 'lucide-react'

/**
 * The storefront enquiry box.
 *
 * Chat sits ahead of booking on purpose: it is the step through which a coach
 * closes a client. This is an enquiry box, not a messenger -- no attachments,
 * no typing indicators, no read receipts.
 */

const CTA_COPY = 'Chat with your coach before booking a session.'
const POLL_MS = 20_000
const MAX_BODY = 5000

interface ChatMessage {
  id: string
  body: string
  senderId: string
  createdAt: string
}

interface Props {
  handle: string
  coachName: string
  online: boolean
  responseMinutes: number | null
  signedIn: boolean
  /** Where this storefront is mounted, so sign-in returns the visitor to it. */
  returnPath: string
}

/** Presence shows only what is known; an absent number stays absent. */
function presenceLine(online: boolean, responseMinutes: number | null): string | null {
  if (online) return 'Online now'
  if (responseMinutes != null) return `Usually replies in about ${responseMinutes} minutes`
  return null
}

export function StorefrontChat({
  handle,
  coachName,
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
          className="inline-flex items-center gap-2 rounded-full bg-mv-plum px-5 py-2.5 text-sm font-semibold text-white hover:opacity-90"
        >
          <MessageCircle className="w-4 h-4" aria-hidden="true" />
          {CTA_COPY}
        </Link>
        {presence && <p className="mt-3 text-sm text-mv-ink/60">{presence}</p>}
      </div>
    )
  }

  return (
    <SignedInChat
      handle={handle}
      coachName={coachName}
      presence={presence}
    />
  )
}

function SignedInChat({
  handle,
  coachName,
  presence,
}: {
  handle: string
  coachName: string
  presence: string | null
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [draft, setDraft] = useState('')
  const [sendError, setSendError] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const endpoint = `/api/coach/chat/${encodeURIComponent(handle)}`
  const endRef = useRef<HTMLDivElement | null>(null)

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
        setMessages(Array.isArray(data?.messages) ? data.messages : [])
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

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'nearest' })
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
      const sent: ChatMessage | undefined = data?.message
      if (sent && typeof sent.id === 'string') {
        setMessages((current) =>
          current.some((m) => m.id === sent.id) ? current : [...current, sent]
        )
      } else {
        await load()
      }
    } catch {
      setSendError('Your message was not sent. Please check your connection and try again.')
    } finally {
      setSending(false)
    }
  }

  return (
    <div>
      <div className="flex items-center gap-2 mb-1">
        <MessageCircle className="w-4 h-4 text-mv-rose" aria-hidden="true" />
        <p className="font-semibold text-mv-plum">{CTA_COPY}</p>
      </div>
      {presence && <p className="text-sm text-mv-ink/60 mb-3">{presence}</p>}

      {messages.length > 0 && (
        <ul
          className="my-4 max-h-72 overflow-y-auto space-y-2"
          aria-label={`Conversation with ${coachName}`}
        >
          {messages.map((m) => (
            <li
              key={m.id}
              className="rounded-xl bg-mv-mist-soft px-3 py-2 text-sm text-mv-ink/80 whitespace-pre-line"
            >
              {m.body}
            </li>
          ))}
        </ul>
      )}
      <div ref={endRef} />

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

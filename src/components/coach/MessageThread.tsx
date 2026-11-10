'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, Send } from 'lucide-react'
import { OfferCard, type OfferView } from '@/components/coach/storefront/OfferCard'

interface ThreadMessage {
  id: string
  body: string
  createdAt: string
  senderId: string
  senderName: string
  /** Set on an OFFER message: the card it carries. */
  offer?: OfferView | null
}

/** One conversation, with a composer. */
export function MessageThread({
  conversationId,
  currentUserId,
  title,
  subject,
  messages,
}: {
  conversationId: string
  currentUserId: string
  title: string
  subject: string | null
  messages: ThreadMessage[]
}) {
  const router = useRouter()
  const [body, setBody] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [, startTransition] = useTransition()

  const send = async (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = body.trim()
    if (!trimmed) return

    setSending(true)
    setError(null)
    try {
      const res = await fetch('/api/coach/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ conversationId, body: trimmed }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        setError(data.error ?? 'Message not sent.')
        setSending(false)
        return
      }
      setBody('')
      startTransition(() => router.refresh())
    } catch {
      setError('Network error. Please try again.')
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white flex flex-col h-[32rem]">
      <header className="p-4 border-b border-slate-100 bg-slate-50/60">
        <h2 className="font-semibold text-slate-900">{title}</h2>
        {subject && <p className="text-xs text-mv-plum mt-0.5">{subject}</p>}
      </header>

      <div className="flex-1 overflow-y-auto p-4 space-y-3" role="log" aria-label="Messages" aria-relevant="additions">
        {messages.length === 0 ? (
          <p className="text-sm text-slate-500 text-center py-8">No messages yet.</p>
        ) : (
          messages.map((message) => {
            const mine = message.senderId === currentUserId
            if (message.offer) {
              // The sender is the coach who made the offer; the other side is its buyer.
              return (
                <div key={message.id} className={mine ? 'flex justify-end' : 'flex justify-start'}>
                  <OfferCard
                    offer={message.offer}
                    viewer={mine ? 'coach' : 'buyer'}
                    onChanged={() => startTransition(() => router.refresh())}
                  />
                </div>
              )
            }
            return (
              <div key={message.id} className={mine ? 'flex justify-end' : 'flex justify-start'}>
                <div
                  className={`max-w-[75%] rounded-2xl px-4 py-2.5 ${
                    mine
                      ? 'bg-mv-plum text-white rounded-br-sm'
                      : 'bg-mv-mist text-mv-ink rounded-bl-sm'
                  }`}
                >
                  {!mine && (
                    <p className="text-[11px] font-semibold text-mv-plum/70 mb-0.5">
                      {message.senderName}
                    </p>
                  )}
                  <p className="text-sm whitespace-pre-wrap leading-relaxed">{message.body}</p>
                  <p className={`text-[10px] mt-1 ${mine ? 'text-white/50' : 'text-mv-ink/40'}`}>
                    {new Date(message.createdAt).toLocaleString('en', {
                      day: 'numeric',
                      month: 'short',
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                  </p>
                </div>
              </div>
            )
          })
        )}
      </div>

      <form onSubmit={send} className="p-3 border-t border-slate-100 space-y-2">
        {error && <p className="text-xs text-red-600 px-1">{error}</p>}
        <div className="flex gap-2">
          <textarea aria-label="Message"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Write a message…"
            rows={2}
            maxLength={4000}
            className="flex-1 resize-none rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-mv-rose/40 focus:border-mv-rose/40 transition"
          />
          <button
            type="submit"
            disabled={sending || !body.trim()}
            className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-xl bg-mv-plum text-white px-4 text-sm font-semibold hover:bg-mv-plum-soft transition disabled:opacity-50 min-h-[44px]"
          >
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            Send
          </button>
        </div>
      </form>
    </div>
  )
}

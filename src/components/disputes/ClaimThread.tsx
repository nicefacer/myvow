'use client'

import { useEffect, useRef, useState, useTransition } from 'react'

/**
 * The claim thread: the two parties talking beside the evidence.
 *
 * Agreement happens where the figures are, which is why this sits inside the
 * claim rather than in a support ticket. It closes when the claim does -- the
 * server refuses a message either way, and the composer is replaced by a line
 * saying so, rather than letting somebody type into a box that will reject
 * them.
 *
 * The server decides who may read or write; this shows its refusal in a
 * role="alert" region instead of swallowing it.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

export type ThreadMessageView = {
  id: string
  authorRole: 'BUYER' | 'SELLER' | 'ADMIN'
  mine: boolean
  body: string
  createdAt: string
}

const WHO: Record<ThreadMessageView['authorRole'], string> = {
  BUYER: 'Client',
  SELLER: 'Coach',
  ADMIN: 'MyVow',
}

export function ClaimThread({
  claimId,
  initial,
  open,
}: {
  claimId: string
  initial: ThreadMessageView[]
  open: boolean
}) {
  const [messages, setMessages] = useState(initial)
  const [body, setBody] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [, startTransition] = useTransition()
  const end = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' })
  }, [messages.length])

  async function send() {
    const text = body.trim()
    if (!text || sending) return
    setSending(true)
    setError(null)
    try {
      const res = await fetch(`/api/counseling/claims/${encodeURIComponent(claimId)}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: text }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        setError(data?.error ?? 'That message did not send. Please try again.')
        return
      }
      setBody('')
      // Re-read rather than guess: the server decides the author's side.
      const fresh = await fetch(`/api/counseling/claims/${encodeURIComponent(claimId)}/messages`)
      if (fresh.ok) {
        const payload = (await fresh.json()) as { messages: ThreadMessageView[] }
        startTransition(() => setMessages(payload.messages))
      }
    } catch {
      setError('That message did not send. Please check your connection and try again.')
    } finally {
      setSending(false)
    }
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <h2 className="font-semibold text-slate-900">Messages</h2>
      <p className="mt-1 text-sm text-slate-500">
        Everything said here is part of the claim. If the two of you cannot agree, the person who decides
        it reads this.
      </p>

      <ol className="mt-4 space-y-3">
        {messages.length === 0 && (
          <li className="text-sm text-slate-500">
            Nothing said yet. Most claims settle because somebody explained what they meant.
          </li>
        )}
        {messages.map((m) => (
          <li
            key={m.id}
            className={
              m.mine
                ? 'rounded-xl border border-mv-plum/20 bg-mv-plum/5 px-4 py-3'
                : 'rounded-xl border border-slate-200 bg-slate-50 px-4 py-3'
            }
          >
            <p className="text-xs font-semibold text-slate-500">
              {m.mine ? 'You' : WHO[m.authorRole]}
              {' - '}
              {new Date(m.createdAt).toLocaleString('en-US', {
                day: 'numeric',
                month: 'short',
                hour: 'numeric',
                minute: '2-digit',
              })}
            </p>
            <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800">{m.body}</p>
          </li>
        ))}
        <div ref={end} />
      </ol>

      {open ? (
        <div className="mt-4 space-y-2">
          <label className="block text-sm font-medium text-slate-700" htmlFor="claim-message">
            Add a message
          </label>
          <textarea
            id="claim-message"
            rows={3}
            maxLength={4000}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            placeholder="Say what you mean plainly. This is read by the other person, and by MyVow if it comes to us."
          />
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-400">{body.trim().length}/4000</span>
            <button
              type="button"
              onClick={send}
              disabled={sending || body.trim().length === 0}
              className="rounded-lg bg-mv-plum px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {sending ? 'Sending...' : 'Send'}
            </button>
          </div>
        </div>
      ) : (
        <p className="mt-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
          This claim is closed, so the thread is closed with it. It stays here as the record. Anything
          further goes to support.
        </p>
      )}

      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}
    </section>
  )
}

'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'

/**
 * Add-ons on a job that is already running: the buyer asks, the seller answers.
 *
 * This is the screen that makes the refund policy fair. Section 5 gives nothing
 * back where the work was delivered as agreed and the buyer then wanted more --
 * which is only just if the wanting has somewhere else to go. So the panel sits
 * on the order itself, and it says what it is for in those words.
 *
 * It also says the part that protects the seller: they may decline, and
 * declining is not a failure to deliver. A buyer who reads that before asking
 * is less likely to treat a no as a shortfall.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

export type AddOnView = {
  id: string
  status: string
  request: string
  reply: string | null
  freeAgreed: boolean
  priceCents: number | null
  askedAt: string
}

const STATUS: Record<string, string> = {
  ASKED: 'Waiting for your coach to answer',
  OFFERED_FREE: 'Your coach will do it at no charge - accept it below',
  QUOTED: 'Your coach has named a price - pay it from the offer in your messages',
  AGREED: 'Agreed',
  DECLINED: 'Declined',
  WITHDRAWN: 'Withdrawn',
}

const SELLER_STATUS: Record<string, string> = {
  ASKED: 'Waiting on you',
  OFFERED_FREE: 'You offered to do it free - waiting on the client',
  QUOTED: 'You named a price - waiting on the client to pay it',
  AGREED: 'Agreed',
  DECLINED: 'You declined it',
  WITHDRAWN: 'The client withdrew it',
}

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`

export function AddOnPanel({
  surface,
  surfaceId,
  role,
  initial,
}: {
  surface: 'ESCROW' | 'COACH_ORDER'
  surfaceId: string
  role: 'BUYER' | 'SELLER'
  initial: AddOnView[]
}) {
  const router = useRouter()
  const [asking, setAsking] = useState(false)
  const [request, setRequest] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [, startTransition] = useTransition()

  async function post(url: string, body: unknown, key: string) {
    if (busy) return
    setBusy(key)
    setError(null)
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        setError(data?.error ?? 'That did not go through. Please try again.')
        return false
      }
      startTransition(() => router.refresh())
      return true
    } catch {
      setError('That did not go through. Please check your connection and try again.')
      return false
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="mt-3 space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
      <div>
        <h2 className="font-semibold text-slate-900">Add-ons</h2>
        <p className="mt-1 text-sm text-slate-600">
          {role === 'BUYER'
            ? 'Want something beyond what you agreed? Ask for it here rather than raising a claim -- work delivered as agreed is not refundable just because you want more. Your coach decides whether to do it free or for a fee, and you decide whether to accept.'
            : 'Where a client asks for more than you agreed. You decide: do it at no charge, name a price, or say no. Saying no is not a failure to deliver -- what you agreed is what you agreed.'}
        </p>
      </div>

      {initial.length > 0 && (
        <ul className="space-y-2">
          {initial.map((a) => (
            <li key={a.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <p className="whitespace-pre-wrap text-sm text-slate-800">{a.request}</p>
              <p className="mt-1 text-xs font-medium text-slate-500">
                {(role === 'BUYER' ? STATUS : SELLER_STATUS)[a.status] ?? a.status}
                {a.priceCents !== null ? ` - ${money(a.priceCents)}` : ''}
                {a.freeAgreed && a.priceCents === null ? ' - no charge' : ''}
              </p>
              {a.reply && (
                <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">
                  <span className="font-medium">{role === 'BUYER' ? 'Your coach: ' : 'You: '}</span>
                  {a.reply}
                </p>
              )}

              {role === 'BUYER' && a.status === 'OFFERED_FREE' && (
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => post(`/api/addons/${a.id}`, { move: 'decide', decision: 'accept' }, a.id)}
                    disabled={busy !== null}
                    className="rounded-lg bg-mv-plum px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    Accept it
                  </button>
                  <button
                    type="button"
                    onClick={() => post(`/api/addons/${a.id}`, { move: 'decide', decision: 'decline' }, a.id)}
                    disabled={busy !== null}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-50"
                  >
                    No thanks
                  </button>
                </div>
              )}
              {role === 'BUYER' && a.status === 'ASKED' && (
                <button
                  type="button"
                  onClick={() => post(`/api/addons/${a.id}`, { move: 'decide', decision: 'withdraw' }, a.id)}
                  disabled={busy !== null}
                  className="mt-2 text-xs font-medium text-slate-500 underline disabled:opacity-50"
                >
                  Withdraw the request
                </button>
              )}
              {role === 'SELLER' && a.status === 'ASKED' && (
                <SellerAnswerAddOn addOnId={a.id} onDone={() => startTransition(() => router.refresh())} />
              )}
            </li>
          ))}
        </ul>
      )}

      {role === 'BUYER' &&
        (asking ? (
          <div className="space-y-2">
            <label htmlFor={`addon-${surfaceId}`} className="block text-sm font-medium text-slate-700">
              What would you like added?
            </label>
            <textarea aria-label="Describe the add-on you want"
              id={`addon-${surfaceId}`}
              rows={3}
              minLength={10}
              maxLength={2000}
              value={request}
              onChange={(e) => setRequest(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              placeholder="Be specific. Your coach prices it from what you write here."
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={async () => {
                  const ok = await post('/api/addons', { surface, id: surfaceId, request }, 'ask')
                  if (ok) {
                    setRequest('')
                    setAsking(false)
                  }
                }}
                disabled={busy !== null || request.trim().length < 10}
                className="rounded-lg bg-mv-plum px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {busy === 'ask' ? 'Sending...' : 'Ask for it'}
              </button>
              <button
                type="button"
                onClick={() => setAsking(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setAsking(true)}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-700 hover:border-mv-plum hover:text-mv-plum"
          >
            Ask for an add-on
          </button>
        ))}

      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
    </section>
  )
}

/** The seller's three answers to one request: free, priced, or no. */
function SellerAnswerAddOn({ addOnId, onDone }: { addOnId: string; onDone: () => void }) {
  const [mode, setMode] = useState<'free' | 'priced' | 'decline'>('priced')
  const [price, setPrice] = useState('')
  const [reply, setReply] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function send() {
    if (busy) return
    const cents = Math.round(Number(price) * 100)
    if (mode === 'priced' && (!Number.isFinite(cents) || cents <= 0)) {
      setError('Name a price, or offer to do it at no charge.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(`/api/addons/${addOnId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          move: 'answer',
          decision: mode,
          reply,
          ...(mode === 'priced' ? { priceCents: cents } : {}),
        }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        setError(data?.error ?? 'That did not go through. Please try again.')
        return
      }
      onDone()
    } catch {
      setError('That did not go through. Please check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-3 space-y-2 border-t border-slate-200 pt-3">
      <div className="flex flex-wrap gap-3 text-xs">
        {(['free', 'priced', 'decline'] as const).map((m) => (
          <label key={m} className="flex items-center gap-1">
            <input type="radio" name={`mode-${addOnId}`} checked={mode === m} onChange={() => setMode(m)} />
            <span className="font-medium text-slate-700">
              {m === 'free' ? 'Do it free' : m === 'priced' ? 'Name a price' : 'Decline'}
            </span>
          </label>
        ))}
      </div>

      {mode === 'priced' && (
        <input aria-label="Price"
          type="text"
          inputMode="decimal"
          value={price}
          onChange={(e) => setPrice(e.target.value)}
          placeholder="Price, e.g. 90"
          className="w-32 rounded-lg border border-slate-300 px-2 py-1 text-sm"
        />
      )}

      <textarea aria-label="Note to the client"
        rows={2}
        minLength={10}
        maxLength={2000}
        value={reply}
        onChange={(e) => setReply(e.target.value)}
        placeholder="What you will do, or why not."
        className="w-full rounded-lg border border-slate-300 px-2 py-1 text-sm"
      />

      {error && (
        <p role="alert" className="text-xs text-red-700">
          {error}
        </p>
      )}

      <button
        type="button"
        onClick={send}
        disabled={busy || reply.trim().length < 10}
        className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
      >
        {busy ? 'Sending...' : 'Send your answer'}
      </button>
    </div>
  )
}

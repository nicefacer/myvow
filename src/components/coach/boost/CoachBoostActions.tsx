'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { BoostOptions } from '@/components/promotions/BoostOptions'

/**
 * My Bookings section 7 actions (spec 6.4): ask for a boost, or -- once an
 * admin has approved the request -- pick an admin-priced placement and pay
 * through Stripe. Every refusal is shown.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
export function CoachBoostActions({ mode, requestId }: { mode: 'request' | 'pay'; requestId: string | null }) {
  const router = useRouter()
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [, startTransition] = useTransition()

  async function ask(event: React.FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy('request')
    setError(null)
    try {
      const res = await fetch('/api/coach/boost', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => null)
        setError(data?.error ?? 'Your request was not sent. Please try again.')
        return
      }
      setNote('')
      startTransition(() => router.refresh())
    } catch {
      setError('Your request was not sent. Please check your connection.')
    } finally {
      setBusy(null)
    }
  }

  async function pay(placement: string) {
    if (!requestId || busy) return
    setBusy(placement)
    setError(null)
    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'promotion',
          promotionRequestId: requestId,
          placement,
          successUrl: `${window.location.origin}/coach/provider-dashboard/bookings?boost=paid`,
          cancelUrl: `${window.location.origin}/coach/provider-dashboard/bookings`,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (data.url) {
        window.location.href = data.url
        return
      }
      setError(data.error ?? 'Checkout could not start. Please try again.')
    } catch {
      setError('Checkout could not start. Please check your connection.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-2">
      {mode === 'request' ? (
        <form onSubmit={ask} className="space-y-2">
          <label className="block text-sm">
            <span className="text-slate-700">Anything the reviewer should know (optional)</span>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={1000}
              rows={2}
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </label>
          <button
            type="submit"
            disabled={busy !== null}
            className="rounded-lg bg-mv-plum px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
          >
            {busy === 'request' ? 'Sending' : 'Ask for a boost'}
          </button>
        </form>
      ) : (
        <BoostOptions entityType="COACH_PROFILE" busyPlacement={busy} onPick={pay} />
      )}
      <div role="alert" className="text-sm text-red-700 empty:hidden">
        {error}
      </div>
    </div>
  )
}

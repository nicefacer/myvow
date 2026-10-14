'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'

/**
 * Changes the platform's selling commission (spec 6.3). POSTs to
 * /api/admin/platform-fee, which retires the current version and inserts a new
 * one -- never an edit -- so rates already frozen onto past bookings and
 * orders are untouched.
 *
 * Two steps on purpose: this number changes what every coach is charged on
 * every future sale, so the admin sees "from X% to Y%" before it is saved.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

/** "17", "17.5" or "17.25" -> 1700 / 1750 / 1725; null when not a usable percentage. Exported for tests. */
export function percentToBps(value: string): number | null {
  const trimmed = value.trim()
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(trimmed)) return null
  const bps = Math.round(Number(trimmed) * 100)
  return bps <= 5000 ? bps : null
}

export function PlatformFeeForm({ currentBps }: { currentBps: number | null }) {
  const router = useRouter()
  const [percent, setPercent] = useState('')
  const [note, setNote] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const [, startTransition] = useTransition()

  const bps = percentToBps(percent)
  const fmt = (b: number) => `${(b / 100).toFixed(2)}%`

  function review(event: React.FormEvent) {
    event.preventDefault()
    setSaved(null)
    if (bps === null) {
      setError('Enter a percentage from 0 to 50, with at most two decimal places.')
      return
    }
    if (bps === currentBps) {
      setError('That is already the current rate.')
      return
    }
    setError(null)
    setConfirming(true)
  }

  async function save() {
    if (bps === null || saving) return
    setSaving(true)
    setError(null)
    try {
      const res = await fetch('/api/admin/platform-fee', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ feeBps: bps, ...(note.trim() ? { note: note.trim() } : {}) }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => null)
        setError(data?.error ?? 'The rate was not changed. Please try again.')
        return
      }
      setSaved(`The platform fee is now ${fmt(bps)}. Sales already made keep the rate they were made at.`)
      setPercent('')
      setNote('')
      setConfirming(false)
      startTransition(() => router.refresh())
    } catch {
      setError('The rate was not changed. Please check your connection and try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={review} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
        <label className="block text-sm">
          <span className="text-slate-700">New rate (%)</span>
          <input
            value={percent}
            onChange={(e) => {
              setPercent(e.target.value)
              setConfirming(false)
            }}
            inputMode="decimal"
            placeholder="17.00"
            required
            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
          />
        </label>
        <label className="block text-sm">
          <span className="text-slate-700">Reason (kept in the history)</span>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={300}
            placeholder="Board decision, 1 Nov"
            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
          />
        </label>
      </div>

      {confirming && bps !== null ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 space-y-2">
          <p>
            Change the platform fee from {currentBps === null ? 'the default' : fmt(currentBps)} to {fmt(bps)}? It applies
            to every sale from now on, unless a coach has her own override.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={save}
              disabled={saving}
              className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
            >
              {saving ? 'Saving' : 'Yes, change it'}
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button type="submit" className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white">
          Review change
        </button>
      )}

      <div role="alert" className="text-sm text-red-700 empty:hidden">
        {error}
      </div>
      <p role="status" className="text-sm text-emerald-700 empty:hidden">
        {saved}
      </p>
    </form>
  )
}

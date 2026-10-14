'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'

/**
 * Sets the shop admin fee (Slice 23, Model A): a percentage of the product
 * price or a flat amount per unit, charged to the buyer on top of the price.
 * Two steps, like the platform fee: review "from X to Y", then confirm.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
export function ShopFeeForm({ current }: { current: { kind: 'PERCENT' | 'FLAT'; amount: number } | null }) {
  const router = useRouter()
  const [kind, setKind] = useState<'PERCENT' | 'FLAT'>(current?.kind ?? 'PERCENT')
  const [value, setValue] = useState('')
  const [note, setNote] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const [, startTransition] = useTransition()

  const describe = (k: 'PERCENT' | 'FLAT', amount: number) =>
    k === 'PERCENT' ? `${(amount / 100).toFixed(2)}% of the price` : `$${(amount / 100).toFixed(2)} per item`

  /** "10" or "10.5" -> bps / cents; null when not usable. */
  function parsed(): number | null {
    const v = value.trim()
    if (!/^\d{1,3}(\.\d{1,2})?$/.test(v)) return null
    const n = Math.round(Number(v) * 100)
    return kind === 'PERCENT' ? (n <= 5000 ? n : null) : n <= 10_000 ? n : null
  }

  function review(event: React.FormEvent) {
    event.preventDefault()
    setSaved(null)
    if (parsed() === null) {
      setError(kind === 'PERCENT' ? 'Enter a percentage from 0 to 50.' : 'Enter an amount from 0 to 100 dollars.')
      return
    }
    setError(null)
    setConfirming(true)
  }

  async function save() {
    const amount = parsed()
    if (amount === null || saving) return
    setSaving(true)
    setError(null)
    try {
      const res = await fetch('/api/admin/shop-fee', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, amount, ...(note.trim() ? { note: note.trim() } : {}) }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => null)
        setError(data?.error ?? 'The fee was not changed.')
        return
      }
      setSaved(`The shop fee is now ${describe(kind, amount)}. Orders already placed keep the fee they were placed with.`)
      setConfirming(false)
      setValue('')
      setNote('')
      startTransition(() => router.refresh())
    } catch {
      setError('The fee was not changed. Please check your connection.')
    } finally {
      setSaving(false)
    }
  }

  const input = 'mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm'
  return (
    <form onSubmit={review} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[10rem_10rem_1fr]">
        <label className="block text-sm">
          <span className="text-slate-700">Type</span>
          <select value={kind} onChange={(e) => { setKind(e.target.value as 'PERCENT' | 'FLAT'); setConfirming(false) }} className={input}>
            <option value="PERCENT">Percentage</option>
            <option value="FLAT">Flat per item</option>
          </select>
        </label>
        <label className="block text-sm">
          <span className="text-slate-700">{kind === 'PERCENT' ? 'Percent (%)' : 'Amount ($)'}</span>
          <input value={value} onChange={(e) => { setValue(e.target.value); setConfirming(false) }} inputMode="decimal" required className={input} />
        </label>
        <label className="block text-sm">
          <span className="text-slate-700">Reason (kept in the history)</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} className={input} />
        </label>
      </div>
      {confirming ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 space-y-2">
          <p>
            Change the shop fee from {current ? describe(current.kind, current.amount) : 'none'} to {describe(kind, parsed() ?? 0)}? Buyers pay
            it on top of the product price on every order from now on; sellers still receive the full price.
          </p>
          <div className="flex gap-2">
            <button type="button" onClick={save} disabled={saving} className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">
              {saving ? 'Saving' : 'Yes, change it'}
            </button>
            <button type="button" onClick={() => setConfirming(false)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm">
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button type="submit" className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white">
          Review change
        </button>
      )}
      <div role="alert" className="text-sm text-red-700 empty:hidden">{error}</div>
      <p role="status" className="text-sm text-emerald-700 empty:hidden">{saved}</p>
    </form>
  )
}

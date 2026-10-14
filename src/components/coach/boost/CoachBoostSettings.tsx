'use client'

import { useState } from 'react'

/**
 * The Settings switch for storefront boosting (spec 6.4). Off by default:
 * with it off, My Bookings only explains what boosting does.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
export function CoachBoostSettings({ initialOptIn }: { initialOptIn: boolean }) {
  const [optIn, setOptIn] = useState(initialOptIn)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function toggle(next: boolean) {
    setSaving(true)
    setError(null)
    try {
      const res = await fetch('/api/coach/boost', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ optIn: next }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => null)
        setError(data?.error ?? 'Not saved. Please try again.')
        return
      }
      setOptIn(next)
    } catch {
      setError('Not saved. Please check your connection.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="mb-6 rounded-2xl border border-slate-200 bg-white p-5">
      <h2 className="text-lg font-semibold text-slate-900">Boost your storefront</h2>
      <p className="mt-1 text-sm text-slate-500">
        Boosting is a paid placement that moves your storefront up the Meet your coach directory for a set number of
        days. It is separate from the platform fee on your sales, and nothing is charged until you choose a placement
        and pay. Once on, manage it from My Bookings.
      </p>
      <label className="mt-3 flex items-center gap-3 text-sm text-slate-800">
        <input type="checkbox" checked={optIn} disabled={saving} onChange={(e) => toggle(e.target.checked)} />
        Offer me boosting in My Bookings
      </label>
      <div role="alert" className="mt-2 text-sm text-red-700 empty:hidden">
        {error}
      </div>
    </section>
  )
}

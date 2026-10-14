'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Sparkles } from 'lucide-react'

/**
 * Asks for a fresh suggestions pass (My Bookings section 6). The page renders
 * the stored result; this only triggers a run and refreshes. Refusals (not
 * enough activity, daily limit, AI unavailable) are shown, never swallowed.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
export function SuggestButton({ label }: { label: string }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [, startTransition] = useTransition()

  async function run() {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/coach/storefront/suggestions', { method: 'POST' })
      if (!res.ok) {
        const data = await res.json().catch(() => null)
        setError(data?.error ?? 'Suggestions could not be made right now. Please try again later.')
        return
      }
      startTransition(() => router.refresh())
    } catch {
      setError('Suggestions could not be made right now. Please check your connection.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-1">
      <button
        type="button"
        onClick={run}
        disabled={busy}
        className="inline-flex items-center gap-2 rounded-lg bg-mv-plum px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
      >
        <Sparkles className="h-4 w-4" aria-hidden="true" />
        {busy ? 'Thinking it over' : label}
      </button>
      <div role="alert" className="text-sm text-red-700 empty:hidden">
        {error}
      </div>
    </div>
  )
}

'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CheckCircle, Loader2, XCircle, Eye } from 'lucide-react'

type Status = 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED'

/** Review controls for one coach application. */
export function ApplicationActions({ id, status }: { id: string; status: string }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [busy, setBusy] = useState<Status | null>(null)
  const [error, setError] = useState<string | null>(null)

  const act = async (next: Status) => {
    setBusy(next)
    setError(null)
    try {
      const res = await fetch('/api/admin/coach-applications', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, status: next }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        setError(data.error ?? 'That did not work.')
        setBusy(null)
        return
      }
      startTransition(() => router.refresh())
    } catch {
      setError('Network error. Please try again.')
    } finally {
      setBusy(null)
    }
  }

  const disabled = busy !== null || pending
  const decided = status === 'APPROVED' || status === 'REJECTED'

  if (decided) {
    return (
      <span className="text-xs text-gray-400 shrink-0">
        Reviewed — {status.toLowerCase()}
      </span>
    )
  }

  return (
    <div className="flex flex-wrap items-center gap-2 shrink-0">
      {error && <span className="text-xs text-red-600 mr-1">{error}</span>}

      {status === 'PENDING' && (
        <button
          type="button"
          onClick={() => act('UNDER_REVIEW')}
          disabled={disabled}
          className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg bg-amber-50 text-amber-700 hover:bg-amber-100 transition-colors disabled:opacity-50 min-h-[36px]"
        >
          {busy === 'UNDER_REVIEW' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Eye className="w-3.5 h-3.5" />}
          Start review
        </button>
      )}

      <button
        type="button"
        onClick={() => act('APPROVED')}
        disabled={disabled}
        className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-colors disabled:opacity-50 min-h-[36px]"
      >
        {busy === 'APPROVED' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle className="w-3.5 h-3.5" />}
        Approve
      </button>

      <button
        type="button"
        onClick={() => act('REJECTED')}
        disabled={disabled}
        className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg bg-red-50 text-red-700 hover:bg-red-100 transition-colors disabled:opacity-50 min-h-[36px]"
      >
        {busy === 'REJECTED' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <XCircle className="w-3.5 h-3.5" />}
        Reject
      </button>
    </div>
  )
}

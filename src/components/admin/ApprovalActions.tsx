'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CheckCircle, Loader2, XCircle } from 'lucide-react'

/**
 * Approve / reject controls for one item in the moderation queue.
 * Posts to the existing /api/admin/content-approval PATCH endpoint.
 */
export function ApprovalActions({
  entityId,
  entityType,
}: {
  entityId: string
  entityType: string
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [busy, setBusy] = useState<'APPROVE' | 'REJECT' | null>(null)
  const [error, setError] = useState<string | null>(null)

  const act = async (action: 'APPROVE' | 'REJECT') => {
    setBusy(action)
    setError(null)
    try {
      const res = await fetch('/api/admin/content-approval', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entityId, entityType, action }),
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

  return (
    <div className="flex items-center gap-2 shrink-0">
      {error && <span className="text-xs text-red-600 mr-2">{error}</span>}

      <button
        type="button"
        onClick={() => act('APPROVE')}
        disabled={disabled}
        className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-colors disabled:opacity-50 min-h-[36px]"
      >
        {busy === 'APPROVE' ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
        ) : (
          <CheckCircle className="w-3.5 h-3.5" />
        )}
        Approve
      </button>

      <button
        type="button"
        onClick={() => act('REJECT')}
        disabled={disabled}
        className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg bg-red-50 text-red-700 hover:bg-red-100 transition-colors disabled:opacity-50 min-h-[36px]"
      >
        {busy === 'REJECT' ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
        ) : (
          <XCircle className="w-3.5 h-3.5" />
        )}
        Reject
      </button>
    </div>
  )
}

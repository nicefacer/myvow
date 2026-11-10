'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CheckCircle, Loader2, XCircle, MessageSquareWarning } from 'lucide-react'

/** Approve / request-changes / reject controls for one PromotionRequest. */
export function PromotionApprovalActions({ promotionId }: { promotionId: string }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [busy, setBusy] = useState<'APPROVE' | 'CHANGES_REQUESTED' | 'REJECT' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [noteFor, setNoteFor] = useState<'CHANGES_REQUESTED' | 'REJECT' | null>(null)
  const [note, setNote] = useState('')

  const act = async (decision: 'APPROVE' | 'CHANGES_REQUESTED' | 'REJECT', noteValue?: string) => {
    setBusy(decision)
    setError(null)
    try {
      const res = await fetch(`/api/admin/promotions/${promotionId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, note: noteValue }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        setError(data.error ?? 'That did not work.')
        setBusy(null)
        return
      }
      setNoteFor(null)
      setNote('')
      startTransition(() => router.refresh())
    } catch {
      setError('Network error. Please try again.')
    } finally {
      setBusy(null)
    }
  }

  const disabled = busy !== null || pending

  if (noteFor) {
    return (
      <div className="space-y-2">
        {error && <p className="text-xs text-red-600">{error}</p>}
        <textarea aria-label="Note to the coach"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={noteFor === 'REJECT' ? 'Why is this being rejected?' : 'What needs to change?'}
          className="w-full text-sm rounded-lg border border-slate-300 p-2 min-h-[70px]"
        />
        <div className="flex gap-2">
          <button
            type="button"
            disabled={disabled || note.trim().length < 5}
            onClick={() => act(noteFor, note)}
            className="text-xs font-semibold px-3 py-2 rounded-lg bg-plum-600 text-white disabled:opacity-50"
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Send'}
          </button>
          <button
            type="button"
            onClick={() => { setNoteFor(null); setNote('') }}
            className="text-xs font-semibold px-3 py-2 rounded-lg bg-slate-100 text-slate-600"
          >
            Cancel
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="flex items-center gap-2 flex-wrap">
      {error && <span className="text-xs text-red-600 mr-2">{error}</span>}
      <button
        type="button"
        onClick={() => act('APPROVE')}
        disabled={disabled}
        className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 min-h-[36px]"
      >
        {busy === 'APPROVE' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle className="w-3.5 h-3.5" />}
        Approve
      </button>
      <button
        type="button"
        onClick={() => setNoteFor('CHANGES_REQUESTED')}
        disabled={disabled}
        className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg bg-amber-50 text-amber-700 hover:bg-amber-100 disabled:opacity-50 min-h-[36px]"
      >
        <MessageSquareWarning className="w-3.5 h-3.5" />
        Request changes
      </button>
      <button
        type="button"
        onClick={() => setNoteFor('REJECT')}
        disabled={disabled}
        className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg bg-red-50 text-red-700 hover:bg-red-100 disabled:opacity-50 min-h-[36px]"
      >
        <XCircle className="w-3.5 h-3.5" />
        Reject
      </button>
    </div>
  )
}

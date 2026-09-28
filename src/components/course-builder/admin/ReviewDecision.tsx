'use client'

/**
 * Approve a course, or send it back to the coach with a note.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { CheckCircle2, Loader2, MessageSquareWarning } from 'lucide-react'
import { toast } from '@/components/ui/use-toast'

export function ReviewDecision({ courseId, highFindings }: { courseId: string; highFindings: number }) {
  const router = useRouter()
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState<'approve' | 'requestChanges' | null>(null)
  const [acknowledged, setAcknowledged] = useState(highFindings === 0)

  async function decide(action: 'approve' | 'requestChanges') {
    setBusy(action)
    try {
      const res = await fetch(`/api/admin/course-reviews/${courseId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(action === 'approve' ? { action } : { action, note }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error((body as { error?: string }).error ?? 'Request failed')
      toast({ title: action === 'approve' ? 'Approved and published' : 'Sent back to the coach' })
      router.push('/admin/course-reviews')
      router.refresh()
    } catch (err) {
      toast({ title: 'Could not record the decision', description: (err as Error).message, variant: 'destructive' })
      setBusy(null)
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
      <h2 className="font-semibold text-slate-900">Decision</h2>
      {highFindings > 0 && (
        <label className="flex items-start gap-2 text-sm text-red-800">
          <input type="checkbox" className="mt-0.5" checked={acknowledged} onChange={(e) => setAcknowledged(e.target.checked)} />
          I have read the {highFindings} high-severity AI finding{highFindings === 1 ? '' : 's'} and checked them myself.
        </label>
      )}
      <button
        type="button"
        disabled={busy !== null || !acknowledged}
        onClick={() => void decide('approve')}
        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
      >
        {busy === 'approve' ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} Approve and publish
      </button>
      <div className="space-y-2 border-t border-slate-100 pt-4">
        <label htmlFor="review-note" className="block text-sm font-medium text-slate-700">
          Or ask the coach for changes
        </label>
        <textarea
          id="review-note"
          rows={4}
          maxLength={5000}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
          placeholder="What needs to change, and where"
        />
        <button
          type="button"
          disabled={busy !== null || note.trim().length < 10}
          onClick={() => void decide('requestChanges')}
          className="inline-flex items-center gap-1.5 rounded-lg border border-orange-300 bg-orange-50 px-4 py-2 text-sm font-semibold text-orange-900 disabled:opacity-40"
        >
          {busy === 'requestChanges' ? <Loader2 className="w-4 h-4 animate-spin" /> : <MessageSquareWarning className="w-4 h-4" />} Request changes
        </button>
      </div>
    </div>
  )
}

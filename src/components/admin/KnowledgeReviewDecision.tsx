'use client'

/**
 * The three buttons a reviewer presses, and the reason box beside them.
 *
 * A rejection cannot be sent without a reason. The server refuses one too,
 * and so does the database -- this is the third copy of that rule and the only
 * one that can say so before the click rather than after it.
 */
import { useState } from 'react'

type Decision = 'APPROVED' | 'REJECTED' | 'CHANGES_REQUESTED'

export function KnowledgeReviewDecision({ documentId }: { documentId: string }) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState<Decision | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<Decision | null>(null)

  async function decide(decision: Decision) {
    if (decision !== 'APPROVED' && !note.trim()) {
      setError('Rejecting or returning a document needs a reason the uploader can act on.')
      return
    }
    setBusy(decision)
    setError(null)
    try {
      const res = await fetch(`/api/admin/knowledge-review/${documentId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, note: note.trim() || null }),
      })
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string }
        setError(body.error ?? 'That decision could not be recorded.')
        return
      }
      setDone(decision)
    } catch {
      setError('That decision could not be sent. Check your connection and try again.')
    } finally {
      setBusy(null)
    }
  }

  if (done) {
    return (
      <p className="text-sm text-slate-600" role="status">
        Recorded: {done.toLowerCase().replace('_', ' ')}. Reload to see the rest of the queue.
      </p>
    )
  }

  return (
    <div className="space-y-2">
      <label className="block text-xs font-medium text-slate-700" htmlFor={`note-${documentId}`}>
        Reason (required to reject or return)
      </label>
      <textarea
        id={`note-${documentId}`}
        className="w-full rounded border border-slate-300 p-2 text-sm"
        rows={2}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="What the uploader needs to know."
      />
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => decide('APPROVED')}
          disabled={busy !== null}
          className="rounded bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50"
        >
          {busy === 'APPROVED' ? 'Approving...' : 'Approve'}
        </button>
        <button
          type="button"
          onClick={() => decide('CHANGES_REQUESTED')}
          disabled={busy !== null}
          className="rounded border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 disabled:opacity-50"
        >
          {busy === 'CHANGES_REQUESTED' ? 'Returning...' : 'Ask for changes'}
        </button>
        <button
          type="button"
          onClick={() => decide('REJECTED')}
          disabled={busy !== null}
          className="rounded border border-red-300 px-3 py-1.5 text-sm font-medium text-red-700 disabled:opacity-50"
        >
          {busy === 'REJECTED' ? 'Rejecting...' : 'Reject'}
        </button>
      </div>
      {error ? (
        <p className="text-sm text-red-700" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}

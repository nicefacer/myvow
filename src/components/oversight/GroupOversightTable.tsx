'use client'

import { useEffect, useState, useCallback } from 'react'
import { Loader2, Flag } from 'lucide-react'

type OversightGroup = {
  id: string
  name: string
  state: string | null
  mode: 'ONLINE' | 'OFFLINE' | 'BOTH' | null
  status: string
  memberCount: number
  postCount: number
  lastActivityAt: string | null
}

/** Ambassador/coach/admin oversight list (Slice 15c-2 Task 4). Counts only. */
export function GroupOversightTable() {
  const [groups, setGroups] = useState<OversightGroup[] | null>(null)
  const [flaggingId, setFlaggingId] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const res = await fetch('/api/oversight/groups')
    if (!res.ok) {
      setGroups([])
      setError('You do not have access to this view.')
      return
    }
    const data = await res.json()
    setGroups(data.groups ?? [])
  }, [])

  useEffect(() => {
    load()
  }, [load])

  async function submitFlag(id: string) {
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      const res = await fetch(`/api/oversight/groups/${id}/flag`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        setError(data.error ?? 'Could not flag the group.')
        return
      }
      setMessage('Flagged. An administrator has been notified.')
      setFlaggingId(null)
      setReason('')
    } finally {
      setBusy(false)
    }
  }

  if (groups === null) {
    return (
      <div className="flex items-center gap-2 text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading groups...
      </div>
    )
  }

  return (
    <div>
      {message && <p className="mb-3 text-sm font-semibold text-emerald-700">{message}</p>}
      {error && <p className="mb-3 text-sm font-semibold text-red-600">{error}</p>}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-4 py-3">Group</th>
              <th className="px-4 py-3">State</th>
              <th className="px-4 py-3">Mode</th>
              <th className="px-4 py-3">Members</th>
              <th className="px-4 py-3">Posts</th>
              <th className="px-4 py-3">Last activity</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {groups.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                  No listed groups.
                </td>
              </tr>
            )}
            {groups.map((g) => (
              <tr key={g.id} className="border-t border-slate-100 align-top">
                <td className="px-4 py-3 font-medium text-slate-800">{g.name}</td>
                <td className="px-4 py-3">{g.state ?? '-'}</td>
                <td className="px-4 py-3">{g.mode ?? '-'}</td>
                <td className="px-4 py-3">{g.memberCount}</td>
                <td className="px-4 py-3">{g.postCount}</td>
                <td className="px-4 py-3">
                  {g.lastActivityAt ? new Date(g.lastActivityAt).toLocaleDateString() : '-'}
                </td>
                <td className="px-4 py-3">
                  {flaggingId === g.id ? (
                    <div className="space-y-2">
                      <textarea aria-label="Reason for admin review"
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        maxLength={500}
                        rows={3}
                        placeholder="Why should an admin review this group?"
                        className="w-64 rounded-lg border border-slate-300 p-2 text-sm"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busy || !reason.trim()}
                          onClick={() => submitFlag(g.id)}
                          className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                        >
                          Send flag
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setFlaggingId(null)
                            setReason('')
                          }}
                          className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setFlaggingId(g.id)
                        setReason('')
                        setMessage(null)
                        setError(null)
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Flag className="h-3.5 w-3.5" /> Flag
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

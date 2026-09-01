'use client'

import { useState } from 'react'

interface RosterRow {
  id: string
  memberName: string
  role: 'MEMBER' | 'LEADER' | 'ADMIN'
  status: 'INVITED' | 'ACTIVE' | 'REMOVED'
  joinedAt: string | null
}

export function ChurchRoster({ churchId, initial }: { churchId: string; initial: RosterRow[] }) {
  const [rows, setRows] = useState(initial)
  const [email, setEmail] = useState('')
  const [inviteUrl, setInviteUrl] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function invite() {
    setBusy(true)
    setError(null)
    setInviteUrl(null)
    try {
      const res = await fetch(`/api/church/${churchId}/invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      })
      const payload = await res.json()
      if (!res.ok) throw new Error(payload.error ?? 'Could not send that invitation.')
      setInviteUrl(payload.inviteUrl)
      setEmail('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong')
    } finally {
      setBusy(false)
    }
  }

  async function remove(id: string) {
    const res = await fetch(`/api/church/${churchId}/members/${id}`, { method: 'DELETE' })
    if (res.ok) setRows((prev) => prev.filter((r) => r.id !== id))
  }

  return (
    <div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex-1">
          <span className="block text-sm font-medium text-slate-700">Invite by email</span>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="member@example.com"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </label>
        <button
          type="button"
          onClick={invite}
          disabled={busy || !email}
          className="rounded-lg bg-rose-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-40"
        >
          {busy ? 'Sending…' : 'Invite'}
        </button>
      </div>

      {error && (
        <p role="alert" className="mt-3 text-sm text-red-600">
          {error}
        </p>
      )}
      {inviteUrl && (
        <p className="mt-3 break-all rounded bg-slate-50 p-3 text-xs text-slate-700">
          Share this link with them: <span className="font-mono">{inviteUrl}</span>
        </p>
      )}

      <div className="overflow-x-auto">
        <table className="mt-6 w-full text-sm">
          <thead>
            <tr className="border-b text-left text-xs uppercase text-slate-500">
              <th className="py-2">Member</th>
              <th>Role</th>
              <th>Status</th>
              <th>Joined</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-b">
                <td className="py-2">{row.memberName}</td>
                <td className="text-slate-600">{row.role.toLowerCase()}</td>
                <td>
                  <span className={row.status === 'ACTIVE' ? 'text-green-700' : 'text-amber-700'}>
                    {row.status === 'ACTIVE' ? 'Joined' : 'Invited'}
                  </span>
                </td>
                <td className="text-slate-600">{row.joinedAt ?? '—'}</td>
                <td className="text-right">
                  <button type="button" onClick={() => remove(row.id)} className="text-xs underline">
                    Remove
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {rows.length === 0 && (
        <p className="mt-4 text-sm text-slate-500">
          Nobody has joined yet. Invite your first member above.
        </p>
      )}
    </div>
  )
}

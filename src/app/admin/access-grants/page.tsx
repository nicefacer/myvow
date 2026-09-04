'use client'

import { useCallback, useEffect, useState } from 'react'

type Scope = 'ROADMAP' | 'MILESTONES'

const SCOPE_LABEL: Record<Scope, string> = {
  ROADMAP: 'Roadmap',
  MILESTONES: 'Milestones',
}

interface GrantView {
  id: string
  label: string
  scopes: Scope[]
  createdAt: string
  expiresAt: string | null
  revoked: boolean
  lastViewedAt: string | null
  viewCount: number
}

/**
 * Mint and revoke per-viewer roadmap access.
 *
 * The minted password is displayed exactly once, because it is stored only as
 * a bcrypt hash and genuinely cannot be shown again.
 */
export default function AccessGrantsPage() {
  const [grants, setGrants] = useState<GrantView[]>([])
  const [label, setLabel] = useState('')
  const [scopes, setScopes] = useState<Scope[]>(['ROADMAP', 'MILESTONES'])
  const [expiresAt, setExpiresAt] = useState('')
  const [minted, setMinted] = useState<{ label: string; password: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const res = await fetch('/api/admin/access-grants')
    if (!res.ok) {
      setError('Could not load grants.')
      return
    }
    setGrants((await res.json()).grants)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function mint(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/admin/access-grants', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label, scopes, expiresAt: expiresAt || null }),
      })
      const payload = await res.json()
      if (!res.ok) throw new Error(payload.error ?? 'Could not create the grant.')
      setMinted({ label, password: payload.password })
      setLabel('')
      setExpiresAt('')
      setScopes(['ROADMAP', 'MILESTONES'])
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.')
    } finally {
      setBusy(false)
    }
  }

  async function revoke(id: string, grantLabel: string) {
    if (!confirm(`Revoke roadmap access for ${grantLabel}? They lose it on their next page load.`))
      return
    await fetch('/api/admin/access-grants', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    })
    await load()
  }

  return (
    <div className="p-8">
      <h1 className="font-serif text-2xl text-slate-900">Access Grants</h1>
      <p className="mt-2 max-w-2xl text-sm text-slate-600">
        Passwords for the two confidential pages: the product{' '}
        <strong>Roadmap</strong> and the investor <strong>Milestones</strong>{' '}
        record. One grant per viewer, so access can be withdrawn from one person
        without disturbing anyone else, and one password can open both so an
        investor is not juggling two. Stored hashed and shown once.
      </p>

      <form onSubmit={mint} className="mt-8 flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="label" className="block text-sm font-medium">
            Issued to
          </label>
          <input
            id="label"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            maxLength={120}
            placeholder="e.g. Acme Ventures — first meeting"
            className="mt-1 w-72 rounded border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label htmlFor="expires" className="block text-sm font-medium">
            Expires (optional)
          </label>
          <input
            id="expires"
            type="date"
            value={expiresAt}
            onChange={(e) => setExpiresAt(e.target.value)}
            className="mt-1 rounded border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
        <fieldset>
          <legend className="block text-sm font-medium">Opens</legend>
          <div className="mt-1 flex gap-4">
            {(['ROADMAP', 'MILESTONES'] as Scope[]).map((sc) => (
              <label key={sc} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={scopes.includes(sc)}
                  onChange={(e) =>
                    setScopes((prev) =>
                      e.target.checked ? [...prev, sc] : prev.filter((x) => x !== sc)
                    )
                  }
                />
                {SCOPE_LABEL[sc]}
              </label>
            ))}
          </div>
        </fieldset>

        <button
          type="submit"
          disabled={!label.trim() || scopes.length === 0 || busy}
          className="rounded bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-40"
        >
          {busy ? 'Creating…' : 'Create grant'}
        </button>
      </form>

      {error && (
        <p role="alert" className="mt-4 text-sm text-red-600">
          {error}
        </p>
      )}

      {minted && (
        <div className="mt-6 rounded-lg border border-amber-300 bg-amber-50 p-4">
          <p className="text-sm font-medium text-amber-900">
            Password for {minted.label} — copy it now, it cannot be shown again.
          </p>
          <code className="mt-2 block select-all font-mono text-lg tracking-wider text-amber-950">
            {minted.password}
          </code>
          <button
            onClick={() => setMinted(null)}
            className="mt-3 text-xs text-amber-800 underline"
          >
            I have copied it
          </button>
        </div>
      )}

      <div className="mt-10 overflow-x-auto">
        <table className="w-full min-w-[640px] border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-300 text-left">
              <th className="py-2 pr-4 font-medium">Issued to</th>
              <th className="py-2 pr-4 font-medium">Opens</th>
              <th className="py-2 pr-4 font-medium">Created</th>
              <th className="py-2 pr-4 font-medium">Expires</th>
              <th className="py-2 pr-4 font-medium">Views</th>
              <th className="py-2 pr-4 font-medium">Last viewed</th>
              <th className="py-2 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {grants.map((g) => (
              <tr key={g.id} className="border-b border-slate-100">
                <td className="py-2 pr-4">{g.label}</td>
                <td className="py-2 pr-4 text-slate-600">
                  {g.scopes.map((sc) => SCOPE_LABEL[sc]).join(' + ') || '—'}
                </td>
                <td className="py-2 pr-4">{new Date(g.createdAt).toLocaleDateString()}</td>
                <td className="py-2 pr-4">
                  {g.expiresAt ? new Date(g.expiresAt).toLocaleDateString() : '—'}
                </td>
                <td className="py-2 pr-4 tabular-nums">{g.viewCount}</td>
                <td className="py-2 pr-4">
                  {g.lastViewedAt ? new Date(g.lastViewedAt).toLocaleString() : 'never'}
                </td>
                <td className="py-2">
                  {g.revoked ? (
                    <span className="text-slate-400">Revoked</span>
                  ) : (
                    <button
                      onClick={() => revoke(g.id, g.label)}
                      className="text-red-700 underline"
                    >
                      Revoke
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {grants.length === 0 && (
              <tr>
                <td colSpan={7} className="py-6 text-center text-slate-400">
                  No grants yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

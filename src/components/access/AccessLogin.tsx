'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

/**
 * One password field, one message.
 *
 * The server returns the same text for a wrong, revoked, expired and
 * out-of-scope password, and this shows it verbatim. Adding a client-side hint
 * about which case it was would undo that on the only screen a stranger can
 * reach.
 */
export function AccessLogin({
  scope,
  title,
  blurb,
  next,
}: {
  scope: 'ROADMAP' | 'MILESTONES'
  title: string
  blurb: string
  next: string
}) {
  const router = useRouter()
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setSubmitting(true)
    setError(null)
    try {
      const res = await fetch('/api/access/unlock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password, scope }),
      })
      const payload = await res.json()
      if (!res.ok) throw new Error(payload.error ?? 'That password is not valid.')
      router.push(next)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.')
      setSubmitting(false)
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-6">
      <h1 className="font-serif text-2xl text-slate-900">{title}</h1>
      <p className="mt-2 text-sm text-slate-500">{blurb}</p>

      <form onSubmit={submit} className="mt-8">
        <label htmlFor="access-password" className="block text-sm font-medium text-slate-700">
          Password
        </label>
        <input
          id="access-password"
          type="password"
          autoComplete="off"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono tracking-wider"
        />

        {error && (
          <p role="alert" className="mt-3 text-sm text-red-600">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={!password || submitting}
          className="mt-6 w-full rounded-lg bg-slate-900 px-4 py-3 font-medium text-white disabled:opacity-40"
        >
          {submitting ? 'Checking…' : 'Continue'}
        </button>
      </form>
    </main>
  )
}

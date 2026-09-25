'use client'

import { useState } from 'react'
import { REASON_MIN_LENGTH } from '@/lib/reveal-reason'

/**
 * Naming a person behind a pseudonymous admin-list row, once, on purpose.
 *
 * The general counterpart to src/components/reviews/RevealIdentityButton.tsx.
 * src/lib/identity-reveal.ts writes the log row and then reads the name, in one
 * transaction, so an access that cannot be accounted for does not happen. This
 * control is the other half: the only place a staff list asks for a name, shaped
 * so asking costs something and yields as little as possible.
 *
 * The reason is collected and measured HERE, before the request leaves the page,
 * so the gate is visible rather than a 400 after the fact. The identity is held
 * in component state for the length of one look -- never a cache, a store, the
 * URL or storage -- so "Hide" genuinely drops it and looking again is a second
 * recorded look. The number of rows in identity_access_events is then the number
 * of times somebody actually looked.
 *
 * `reasonMinLength` arrives as a prop rather than being imported from
 * @/lib/identity-reveal, which pulls in PrismaClient: importing a value from it
 * here would drag the database client into the browser bundle. The server
 * component that renders the list imports the constant and passes it down.
 */

interface RevealedIdentity {
  firstName: string
  lastName: string
  email: string
}

export function RevealMemberIdentity({
  userId,
  surface,
  reasonMinLength = REASON_MIN_LENGTH,
  label = 'Reveal identity',
  endpoint = '/api/admin/identity/reveal',
}: {
  userId: string
  surface: string
  reasonMinLength?: number
  label?: string
  /**
   * The reveal endpoint. Defaults to the staff route; the coach escalation
   * queue points this at its own coach-authorized route, which enforces that
   * the escalation is a CHAT_ASSISTANT one routed to that coach.
   */
  endpoint?: string
}) {
  const [asking, setAsking] = useState(false)
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [identity, setIdentity] = useState<RevealedIdentity | null>(null)

  const stated = reason.trim()
  const ready = stated.length >= reasonMinLength

  function forget() {
    setIdentity(null)
    setReason('')
    setError(null)
    setAsking(false)
  }

  async function send() {
    if (!ready) return
    setSubmitting(true)
    setError(null)
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, surface, reason: stated }),
      })
      const payload = await res.json().catch(() => null)
      if (!res.ok) {
        throw new Error(payload?.error ?? 'Could not reveal that identity')
      }
      setIdentity({
        firstName: payload?.firstName ?? '',
        lastName: payload?.lastName ?? '',
        email: payload?.email ?? '',
      })
      // Dropped the moment it is recorded: a reason still in the form is one
      // that gets reused for the next person without being reconsidered.
      setReason('')
      setAsking(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not reveal that identity')
    } finally {
      setSubmitting(false)
    }
  }

  if (identity) {
    return (
      <div className="rounded-md border border-slate-300 bg-slate-50 p-2 text-xs">
        <p className="font-medium text-slate-900">
          {identity.firstName} {identity.lastName}
        </p>
        <p className="text-slate-600">{identity.email}</p>
        <button
          type="button"
          onClick={forget}
          className="mt-1.5 rounded border border-slate-300 bg-white px-2 py-1 font-medium text-slate-700 hover:bg-slate-100"
        >
          Hide
        </button>
        <p className="mt-1.5 text-[11px] text-slate-500">
          This look was recorded against your account. Hiding it does not remove the record, and
          opening it again is a second recorded look.
        </p>
      </div>
    )
  }

  if (!asking) {
    return (
      <button
        type="button"
        onClick={() => setAsking(true)}
        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
      >
        {label}
      </button>
    )
  }

  return (
    <div className="rounded-md border border-slate-300 bg-white p-2 text-xs">
      <label className="block text-slate-700">
        Why you need this person&apos;s name
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={2}
          className="mt-1 w-full rounded border border-slate-300 px-2 py-1"
        />
      </label>
      <p className="mt-1 text-[11px] text-slate-500">
        {stated.length} of {reasonMinLength} characters. Recorded with your name.
      </p>
      {error && (
        <p role="alert" className="mt-1 text-red-700">
          {error}
        </p>
      )}
      <div className="mt-1.5 flex gap-2">
        <button
          type="button"
          onClick={send}
          disabled={!ready || submitting}
          className="rounded bg-slate-900 px-2 py-1 font-medium text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {submitting ? 'Recording...' : 'Reveal and record'}
        </button>
        <button
          type="button"
          onClick={forget}
          className="rounded border border-slate-300 bg-white px-2 py-1 font-medium text-slate-700 hover:bg-slate-100"
        >
          Cancel
        </button>
      </div>
    </div>
  )
}

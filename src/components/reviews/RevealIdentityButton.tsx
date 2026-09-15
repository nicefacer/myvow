'use client'

import { useState } from 'react'

/**
 * Naming the member behind a pseudonymous case, once, on purpose.
 *
 * src/lib/reviews/reveal.ts writes the log row and then reads the name, inside
 * one transaction, so that an access which cannot be accounted for does not
 * happen. This control is the other half of that bargain: it is the only place
 * in the staff surface that asks for a name, and everything about it is shaped
 * so that asking costs something and yields as little as possible.
 *
 * Two decisions carry the weight.
 *
 * The reason is collected and measured HERE, before a request leaves the page.
 * The route requires REASON_MIN_LENGTH characters and answers 400 without them.
 * A reviewer who discovers that from a failed request is a reviewer who has
 * lost thirty seconds in the middle of a safeguarding call, and one who learns
 * to type ten characters of anything to get past it -- which is how a log of
 * one-word entries happens, and a log that accounts for nothing while looking
 * like it accounts for everything is worse than no log, because people trust
 * it.
 *
 * And the identity is held in component state for the length of one look. Not
 * in a query cache, not in a store, not in the URL, and never written to
 * storage. A cached identity is one accounted-for reveal read many times over,
 * which defeats the counting the log exists to do; so "Hide" genuinely drops
 * it, and looking again costs another reveal and another row. The cost of that
 * is one extra round trip per look. The benefit is that the number of rows in
 * case_access_events is the number of times somebody actually looked.
 *
 * `reasonMinLength` arrives as a prop rather than being imported from
 * @/lib/reviews/reveal, which owns the constant: that module pulls in
 * PrismaClient, and importing a value from it here would drag the database
 * client into the browser bundle. The server component that renders this table
 * imports it and passes it down, so there is still one source of truth.
 */

interface RevealedIdentity {
  firstName: string
  lastName: string
  email: string
}

export function RevealIdentityButton({
  reviewId,
  reasonMinLength,
}: {
  reviewId: string
  reasonMinLength: number
}) {
  const [asking, setAsking] = useState(false)
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [identity, setIdentity] = useState<RevealedIdentity | null>(null)

  // Trimmed before it is measured, the way the route's Zod schema and the
  // case_access_events_reason_stated CHECK both measure it. Counting the
  // untrimmed string would enable the button on ten spaces and turn a refusal
  // this component could have explained into a 400 it cannot.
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
      const res = await fetch(`/api/admin/reviews/${reviewId}/identity`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: stated }),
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
      // The stated reason is dropped the moment it has been recorded. It is
      // part of the audit row now, and a reason still sitting in a form is a
      // reason that gets reused for the next member without being reconsidered.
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
          Hide this member
        </button>
        <p className="mt-1.5 text-[11px] text-slate-500">
          This look was recorded against your account. Hiding it here does not remove the record,
          and opening it again is a second recorded look.
        </p>
      </div>
    )
  }

  // No error is rendered here, and that is not an omission. A refused reveal
  // leaves `asking` true, so the reviewer stays in the form below with the
  // reason they typed and the refusal beside it -- which is where they can act
  // on it. The only two ways out of the form both clear `error` first, so a
  // branch for it here could never draw and was hiding the fact that this path
  // has nothing to report.
  if (!asking) {
    return (
      <button
        type="button"
        onClick={() => setAsking(true)}
        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
      >
        Reveal member identity
      </button>
    )
  }

  return (
    <div className="rounded-md border border-slate-300 bg-white p-2 text-xs">
      <label className="block text-slate-700">
        Why you need this member&apos;s name
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={2}
          className="mt-1 w-full rounded border border-slate-300 px-2 py-1"
        />
      </label>
      <p className="mt-1 text-[11px] text-slate-500">
        {/*
          Stated as a count rather than as an error after the fact, so the gate
          is visible before the reviewer commits to typing something.
        */}
        {stated.length} of {reasonMinLength} characters. Recorded with your name against this
        case.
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

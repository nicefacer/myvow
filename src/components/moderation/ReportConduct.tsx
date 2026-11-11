'use client'

import { useState } from 'react'

/**
 * Reporting how somebody behaved, from inside the claim it happened in.
 *
 * It is folded away by default and it says the important thing before anybody
 * opens it: THIS CANNOT CHANGE THE MONEY. That sentence is the whole reason
 * the two tracks are separate (amendment M3) -- if a report could void a
 * refund, an accusation would become a bargaining chip in every disagreement.
 * Somebody reporting abuse should know they are not trading away their claim,
 * and somebody considering a tactical report should know it buys them nothing.
 *
 * The claim is posted, not the other person's id: the server works out who the
 * other party is, so no user id is shipped to a browser.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

export function ReportConduct({
  claimId,
  contextKind,
  contextId,
  about,
}: {
  /** Preferred: the claim this is about. The server resolves the other party. */
  claimId?: string
  contextKind?: string
  contextId?: string
  /** How to name the other person, e.g. "your coach" or "the client". */
  about: string
}) {
  const id = claimId ?? contextId
  const [open, setOpen] = useState(false)
  const [detail, setDetail] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function send() {
    if (busy || !id) return
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/conduct/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(claimId ? { claimId, detail } : { detail, contextKind, contextId }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        setError(data?.error ?? 'That did not send. Please try again.')
        return
      }
      setDone(true)
      setDetail('')
    } catch {
      setError('That did not send. Please check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  if (done) {
    return (
      <p className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
        Thank you. A person at MyVow will read it and decide on its own merits. It changes nothing about
        this claim or any money: those are decided on the evidence of the work.
      </p>
    )
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="text-sm font-medium text-slate-500 underline hover:text-slate-800"
      >
        Report how {about} has behaved
      </button>
    )
  }

  return (
    <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
      <div>
        <h2 className="font-semibold text-slate-900">Report how {about} has behaved</h2>
        <p className="mt-1 text-sm text-slate-600">
          Abuse, bullying, stalking, insults, provocation, threats, false accusations: tell us and a
          person will read it. It can cost somebody their place on MyVow.
        </p>
        <p className="mt-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
          <span className="font-semibold">This cannot change the money.</span> A report does not affect
          your claim, a refund or a payout, and a claim is never decided on how either of you behaved --
          only on the evidence of the work. The two are kept apart on purpose, so that an accusation can
          never be used as a bargaining chip.
        </p>
      </div>

      <div>
        <label htmlFor="conduct-detail" className="block text-sm font-medium text-slate-700">
          What happened?
        </label>
        <textarea
          id="conduct-detail"
          rows={4}
          minLength={20}
          maxLength={4000}
          value={detail}
          onChange={(e) => setDetail(e.target.value)}
          className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          placeholder="What was said or done, and when. Quote it if you can."
        />
        <p className="mt-1 text-xs text-slate-500">{detail.trim().length}/4000, at least 20</p>
      </div>

      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={send}
          disabled={busy || detail.trim().length < 20}
          className="rounded-lg bg-slate-800 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
        >
          {busy ? 'Sending...' : 'Send the report'}
        </button>
        <button
          type="button"
          onClick={() => {
            setOpen(false)
            setError(null)
          }}
          className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
        >
          Cancel
        </button>
      </div>
    </section>
  )
}

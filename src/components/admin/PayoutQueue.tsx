'use client'

import { useCallback, useEffect, useState } from 'react'

/**
 * Admin: the withdrawal queue a named administrator decides (decision D4).
 *
 * This is the only place in the application a payoutId is visible, and the
 * authorise and reject routes need one, so without it neither could be used:
 * a seller's claimed balance could be neither paid nor returned.
 *
 * What it must make obvious, because the owner's rule is that a human approves
 * a figure the SYSTEM has already checked and never calculates one:
 *   - a payout still waiting for the automatic Stripe check cannot be
 *     authorised at all, and if the check has refused it, the reason is shown;
 *   - an authorised payout is already approved, and the only thing left to do
 *     with it is reject it, which is what unsticks one the Friday run keeps
 *     refusing because a refund left the seller's balance short.
 * Rejecting always asks for a reason: it is stored on the ledger entry that
 * gives the money back, and it is the written record of why a person refused.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
type Row = {
  payoutId: string
  status: 'REQUESTED' | 'VERIFIED' | 'AUTHORISED'
  amountCents: number
  sellerUserId: string
  sellerName: string | null
  sellerEmail: string | null
  queuedAt: string
  verifiedAt: string | null
  verificationFailureReason: string | null
  authorisedAt: string | null
  authorisedByUserId: string | null
}
type Queue = { payouts: Row[]; totalCents: number; truncated: boolean }

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`
const when = (iso: string) => new Date(iso).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })

const STATUS_LABEL: Record<Row['status'], string> = {
  REQUESTED: 'Waiting for the Stripe check',
  VERIFIED: 'Checked, waiting for you',
  AUTHORISED: 'Authorised for the next Friday run',
}

/** The shortest rejection reason the API accepts. */
const REASON_MIN = 10
const REASON_MAX = 300

export function PayoutQueue() {
  const [queue, setQueue] = useState<Queue | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [rejecting, setRejecting] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [done, setDone] = useState<string | null>(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      const res = await fetch('/api/admin/money/payouts')
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        setError(data?.error ?? 'Could not read the payout queue.')
        return
      }
      setQueue(data as Queue)
    } catch {
      setError('Could not read the payout queue.')
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function act(payoutId: string, what: 'authorise' | 'reject') {
    setBusy(payoutId)
    setError(null)
    setDone(null)
    try {
      const res = await fetch(`/api/admin/money/payouts/${payoutId}/${what}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: what === 'reject' ? JSON.stringify({ reason: reason.trim() }) : undefined,
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        setError(data?.error ?? `Could not ${what} this payout.`)
        return
      }
      setDone(what === 'authorise' ? 'Authorised. The Friday run will transfer it.' : 'Rejected. The money is back in the seller balance.')
      setRejecting(null)
      setReason('')
      await load()
    } catch {
      setError(`Could not ${what} this payout.`)
    } finally {
      setBusy(null)
    }
  }

  if (error && !queue) return <p className="text-sm text-red-700">{error}</p>
  if (!queue) return <p className="text-sm text-slate-600">Reading the queue...</p>

  return (
    <div className="space-y-4">
      {error ? <p className="text-sm text-red-700">{error}</p> : null}
      {done ? <p className="text-sm text-emerald-700">{done}</p> : null}

      {queue.payouts.length === 0 ? (
        <p className="text-sm text-slate-600">No withdrawal is waiting for a decision.</p>
      ) : (
        <>
          <p className="text-sm text-slate-600">
            {queue.payouts.length} waiting, {money(queue.totalCents)} in all, oldest request first -- the order the Friday
            run pays in.
            {queue.truncated ? ' More are waiting than are shown here.' : ''}
          </p>
          <ul className="space-y-3">
            {queue.payouts.map((p) => (
              <li key={p.payoutId} className="rounded-lg border border-slate-200 p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-serif text-lg">{money(p.amountCents)}</span>
                  <span className="text-xs text-slate-500">{STATUS_LABEL[p.status]}</span>
                </div>
                <p className="mt-1 text-sm text-slate-700">
                  {p.sellerName ?? 'Account no longer exists'}
                  {p.sellerEmail ? ` (${p.sellerEmail})` : ''}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Requested {when(p.queuedAt)}
                  {p.verifiedAt ? ` - checked with Stripe ${when(p.verifiedAt)}` : ''}
                  {p.authorisedAt ? ` - authorised ${when(p.authorisedAt)}` : ''}
                </p>
                {p.verificationFailureReason ? (
                  <p className="mt-2 text-sm text-amber-700">Stripe check: {p.verificationFailureReason}</p>
                ) : null}
                {p.status === 'REQUESTED' ? (
                  <p className="mt-2 text-xs text-slate-500">
                    This cannot be authorised until the automatic Stripe check passes. The hourly check will try again;
                    reject it if it should not be paid.
                  </p>
                ) : null}

                <div className="mt-3 flex flex-wrap gap-2">
                  {p.status === 'VERIFIED' ? (
                    <button
                      type="button"
                      disabled={busy === p.payoutId}
                      onClick={() => act(p.payoutId, 'authorise')}
                      className="rounded-md bg-slate-900 px-3 py-1.5 text-sm text-white disabled:opacity-50"
                    >
                      Authorise {money(p.amountCents)}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    disabled={busy === p.payoutId}
                    onClick={() => {
                      setRejecting(rejecting === p.payoutId ? null : p.payoutId)
                      setReason('')
                    }}
                    className="rounded-md border border-slate-300 px-3 py-1.5 text-sm disabled:opacity-50"
                  >
                    {rejecting === p.payoutId ? 'Cancel' : 'Reject and return the money'}
                  </button>
                </div>

                {rejecting === p.payoutId ? (
                  <div className="mt-3 space-y-2">
                    <label className="block text-xs text-slate-600" htmlFor={`reason-${p.payoutId}`}>
                      Why (kept on the ledger entry that returns the money, {REASON_MIN} to {REASON_MAX} characters)
                    </label>
                    <textarea
                      id={`reason-${p.payoutId}`}
                      value={reason}
                      maxLength={REASON_MAX}
                      onChange={(e) => setReason(e.target.value)}
                      className="w-full rounded-md border border-slate-300 p-2 text-sm"
                      rows={2}
                    />
                    <button
                      type="button"
                      disabled={busy === p.payoutId || reason.trim().length < REASON_MIN}
                      onClick={() => act(p.payoutId, 'reject')}
                      className="rounded-md bg-red-700 px-3 py-1.5 text-sm text-white disabled:opacity-50"
                    >
                      Reject {money(p.amountCents)}
                    </button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

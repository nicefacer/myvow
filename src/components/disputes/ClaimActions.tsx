'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'

/**
 * The two parties' moves on an open claim.
 *
 * The buyer accepts an offer, rejects it, or withdraws. The seller accepts
 * what was asked, or makes ONE offer inside the band -- and the component says
 * so, because a seller who expects to haggle will read a single offer as a
 * trick rather than a protection.
 *
 * Which moves exist is decided by the server's state table; this is handed the
 * ones that could be legal and shows a refusal rather than swallowing it.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

const money = (cents: number, currency: string) => `${currency} ${(cents / 100).toFixed(2)}`

export function BuyerClaimActions({
  claimId,
  counterOfferBps,
  counterOfferCents,
  grossCents,
  currency,
  canDecide,
}: {
  claimId: string
  counterOfferBps: number | null
  counterOfferCents: number | null
  grossCents: number
  currency: string
  /** True when an offer is on the table for them to answer. */
  canDecide: boolean
}) {
  const router = useRouter()
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [, startTransition] = useTransition()

  async function decide(decision: 'accept' | 'reject' | 'withdraw') {
    if (busy) return
    setBusy(decision)
    setError(null)
    try {
      const res = await fetch(`/api/counseling/claims/${encodeURIComponent(claimId)}/decide`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        setError(data?.error ?? 'That did not go through. Please try again.')
        return
      }
      startTransition(() => router.refresh())
    } catch {
      setError('That did not go through. Please check your connection and try again.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
      <h2 className="font-semibold text-slate-900">Your decision</h2>

      {canDecide && counterOfferBps !== null ? (
        <>
          <p className="text-sm text-slate-700">
            Your coach has offered{' '}
            <span className="font-semibold">
              {counterOfferBps / 100}%
              {counterOfferCents !== null ? ` -- ${money(counterOfferCents, currency)} back` : ''}
            </span>
            , so they would keep{' '}
            {counterOfferCents !== null ? money(grossCents - counterOfferCents, currency) : 'the rest'}.
          </p>
          <p className="text-sm text-slate-600">
            Accepting settles it between the two of you and the money goes out in the next weekly refund
            run. Rejecting sends it to a member of MyVow staff, who decides it on the evidence of the
            work -- which may be more or less than this offer.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => decide('accept')}
              disabled={busy !== null}
              className="rounded-lg bg-mv-plum px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {busy === 'accept' ? 'Accepting...' : 'Accept the offer'}
            </button>
            <button
              type="button"
              onClick={() => decide('reject')}
              disabled={busy !== null}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50"
            >
              {busy === 'reject' ? 'Sending...' : 'Reject and send to MyVow'}
            </button>
          </div>
        </>
      ) : (
        <p className="text-sm text-slate-600">
          There is nothing for you to answer right now. You can still withdraw the claim, which puts the
          payment back on its ordinary course.
        </p>
      )}

      <button
        type="button"
        onClick={() => decide('withdraw')}
        disabled={busy !== null}
        className="text-sm font-medium text-slate-500 underline hover:text-slate-800 disabled:opacity-50"
      >
        {busy === 'withdraw' ? 'Withdrawing...' : 'Withdraw this claim'}
      </button>

      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  )
}

export function SellerClaimAnswer({
  claimId,
  requestedBps,
  requestedCents,
  grossCents,
  currency,
  bandFloorBps,
  bandCeilingBps,
}: {
  claimId: string
  requestedBps: number
  requestedCents: number
  grossCents: number
  currency: string
  bandFloorBps: number
  bandCeilingBps: number
}) {
  const router = useRouter()
  const [mode, setMode] = useState<'accept' | 'counter'>('counter')
  const [bps, setBps] = useState(Math.min(Math.max(bandFloorBps, Math.floor(requestedBps / 2)), bandCeilingBps))
  const [statement, setStatement] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [, startTransition] = useTransition()

  const offered = mode === 'accept' ? requestedBps : bps
  const back = Math.floor((grossCents * offered) / 10_000)

  async function send() {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(`/api/counselor/disputes/${encodeURIComponent(claimId)}/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reply: statement,
          ...(mode === 'counter' ? { counterOfferBps: bps } : {}),
        }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        setError(data?.error ?? 'That did not go through. Please try again.')
        return
      }
      setStatement('')
      startTransition(() => router.refresh())
    } catch {
      setError('That did not go through. Please check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
      <div>
        <h2 className="font-semibold text-slate-900">Your answer</h2>
        <p className="mt-1 text-sm text-slate-600">
          The client has asked for{' '}
          <span className="font-semibold">
            {requestedBps / 100}% -- {money(requestedCents, currency)}
          </span>
          . You can accept that, or make <span className="font-semibold">one</span> offer of your own.
          One offer each is the whole negotiation: it is there so neither of you can wear the other down.
        </p>
      </div>

      <fieldset className="space-y-2">
        <legend className="sr-only">Your answer</legend>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="radio"
            name="answer"
            className="mt-1"
            checked={mode === 'accept'}
            onChange={() => setMode('accept')}
          />
          <span>
            <span className="font-medium text-slate-900">Accept {requestedBps / 100}%</span>
            <span className="block text-xs text-slate-500">
              Settles it now. The refund goes out in the next weekly run and your share follows its
              ordinary course.
            </span>
          </span>
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="radio"
            name="answer"
            className="mt-1"
            checked={mode === 'counter'}
            onChange={() => setMode('counter')}
          />
          <span>
            <span className="font-medium text-slate-900">Offer a different figure</span>
            <span className="block text-xs text-slate-500">
              The client then accepts it, or sends the claim to MyVow.
            </span>
          </span>
        </label>
      </fieldset>

      {mode === 'counter' && (
        <div>
          <label htmlFor="counter-bps" className="block text-sm font-medium text-slate-700">
            Your offer
          </label>
          <input
            id="counter-bps"
            type="range"
            min={bandFloorBps}
            max={bandCeilingBps}
            step={500}
            value={bps}
            onChange={(e) => setBps(Number(e.target.value))}
            className="mt-2 w-full"
          />
          <p className="text-sm text-slate-700">
            <span className="font-semibold">{bps / 100}% back</span> -- {money(back, currency)} to the
            client, and you keep {money(grossCents - back, currency)}.
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Attended work settles between {bandFloorBps / 100}% and {bandCeilingBps / 100}%. The ceiling
            is your protection: a client cannot take the whole fee for work that was genuinely done.
          </p>
        </div>
      )}

      <div>
        <label htmlFor="seller-statement" className="block text-sm font-medium text-slate-700">
          Your account of the work
        </label>
        <textarea
          id="seller-statement"
          rows={4}
          minLength={20}
          maxLength={4000}
          value={statement}
          onChange={(e) => setStatement(e.target.value)}
          className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          placeholder="What you agreed, what you delivered, and where the evidence is. This is what the client answers, and what MyVow reads if it comes to us."
        />
        <p className="mt-1 text-xs text-slate-500">{statement.trim().length}/4000, at least 20</p>
      </div>

      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}

      <button
        type="button"
        onClick={send}
        disabled={busy || statement.trim().length < 20}
        className="rounded-lg bg-mv-plum px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
      >
        {busy ? 'Sending...' : mode === 'accept' ? `Accept ${requestedBps / 100}%` : `Offer ${bps / 100}%`}
      </button>
    </div>
  )
}

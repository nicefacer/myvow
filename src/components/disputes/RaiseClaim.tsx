'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'

/**
 * The buyer raises a claim on a purchase.
 *
 * The screen's job is to make the policy visible BEFORE somebody writes out a
 * complaint and has it refused: the three situations are named in the words the
 * refund policy uses, the band is stated and enforced on the slider, and what
 * happens next -- the seller answers, or it goes to MyVow -- is said up front.
 *
 * The server decides everything; this only offers what could be legal. A
 * refusal is shown, never swallowed, because its message carries the policy.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

type Surface = 'ESCROW' | 'COACH_ORDER' | 'COURSE_SALE' | 'SHOP_ITEM'

type Situation = {
  id: 'NOT_ATTENDED' | 'FELL_SHORT' | 'IGNORED'
  claimType: 'SCOPE_FAILURE' | 'QUALITY_SHORTFALL'
  title: string
  detail: string
  /** Fixed figure, or null when the buyer chooses inside the band. */
  bps: number | null
}

const SITUATIONS: Situation[] = [
  {
    id: 'NOT_ATTENDED',
    claimType: 'SCOPE_FAILURE',
    title: 'It was not attended to at all',
    detail:
      'Nothing was delivered. You get the price back, less the transaction fee the card networks keep.',
    bps: 10_000,
  },
  {
    id: 'IGNORED',
    claimType: 'SCOPE_FAILURE',
    title: 'My instructions were ignored, or under 40% was done',
    detail:
      'Work was attempted but not the work you asked for. You get the price back, less the transaction fee.',
    bps: 10_000,
  },
  {
    id: 'FELL_SHORT',
    claimType: 'QUALITY_SHORTFALL',
    title: 'It was attended to, but it fell short',
    detail:
      'Some of the work was done. You choose how much to ask for inside the band below, and the seller can accept it or make one offer back.',
    bps: null,
  },
]

export function RaiseClaim({
  surface,
  surfaceId,
  grossCents,
  currency,
  bandFloorBps,
  bandCeilingBps,
  partyStage,
}: {
  surface: Surface
  surfaceId: string
  grossCents: number
  currency: string
  bandFloorBps: number
  bandCeilingBps: number
  /** False for the shop, where a claim goes straight to MyVow. */
  partyStage: boolean
}) {
  const router = useRouter()
  const [openForm, setOpenForm] = useState(false)
  const [situation, setSituation] = useState<Situation>(SITUATIONS[2])
  const [bps, setBps] = useState(bandFloorBps)
  const [statement, setStatement] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [, startTransition] = useTransition()

  const asking = situation.bps ?? bps
  const money = (cents: number) => `${currency} ${(cents / 100).toFixed(2)}`
  const back = Math.floor((grossCents * asking) / 10_000)

  async function submit() {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/claims', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          surface,
          id: surfaceId,
          claimType: situation.claimType,
          requestedRefundBps: asking,
          statement,
        }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        setError(data?.error ?? 'That did not go through. Please try again.')
        return
      }
      setOpenForm(false)
      setStatement('')
      startTransition(() => router.refresh())
    } catch {
      setError('That did not go through. Please check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  if (!openForm) {
    return (
      <button
        type="button"
        onClick={() => setOpenForm(true)}
        className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-700 hover:border-mv-plum hover:text-mv-plum"
      >
        Raise a claim
      </button>
    )
  }

  return (
    <div className="mt-3 space-y-4 rounded-2xl border border-slate-200 bg-slate-50 p-4">
      <div>
        <h3 className="font-semibold text-slate-900">What happened?</h3>
        <p className="mt-1 text-sm text-slate-600">
          {partyStage
            ? 'Your coach answers first -- they can accept what you ask for, or make one offer back, and you decide. MyVow only steps in if the two of you cannot agree.'
            : 'This one comes straight to MyVow, because we are the seller.'}{' '}
          The payment stops moving as soon as you raise this.
        </p>
      </div>

      <fieldset className="space-y-2">
        <legend className="sr-only">The situation</legend>
        {SITUATIONS.map((s) => (
          <label
            key={s.id}
            className={
              situation.id === s.id
                ? 'block cursor-pointer rounded-xl border border-mv-plum bg-white p-3'
                : 'block cursor-pointer rounded-xl border border-slate-200 bg-white p-3'
            }
          >
            <span className="flex items-start gap-2">
              <input
                type="radio"
                name="situation"
                className="mt-1"
                checked={situation.id === s.id}
                onChange={() => setSituation(s)}
              />
              <span>
                <span className="block text-sm font-semibold text-slate-900">{s.title}</span>
                <span className="block text-xs text-slate-500">{s.detail}</span>
              </span>
            </span>
          </label>
        ))}
      </fieldset>

      {situation.bps === null && (
        <div>
          <label htmlFor="claim-bps" className="block text-sm font-medium text-slate-700">
            How much of {money(grossCents)} are you asking for?
          </label>
          <input
            id="claim-bps"
            type="range"
            min={bandFloorBps}
            max={bandCeilingBps}
            step={500}
            value={bps}
            onChange={(e) => setBps(Number(e.target.value))}
            className="mt-2 w-full"
          />
          <p className="text-sm text-slate-700">
            <span className="font-semibold">
              {asking / 100}% -- {money(back)} back
            </span>
            , so the seller keeps {money(grossCents - back)}.
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Our policy settles attended work between {bandFloorBps / 100}% and {bandCeilingBps / 100}%.
            The floor is there so a seller cannot offer you a token amount; the ceiling is there because
            some of the work was done.
          </p>
        </div>
      )}

      <div>
        <label htmlFor="claim-statement" className="block text-sm font-medium text-slate-700">
          What went wrong?
        </label>
        <textarea
          id="claim-statement"
          rows={4}
          minLength={20}
          maxLength={4000}
          value={statement}
          onChange={(e) => setStatement(e.target.value)}
          className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          placeholder="What you agreed, and what you got. Be specific: this is what the seller answers, and what MyVow reads if it comes to us."
        />
        <p className="mt-1 text-xs text-slate-400">{statement.trim().length}/4000, at least 20</p>
      </div>

      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={submit}
          disabled={busy || statement.trim().length < 20}
          className="rounded-lg bg-mv-plum px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
        >
          {busy ? 'Raising...' : 'Raise the claim'}
        </button>
        <button
          type="button"
          onClick={() => {
            setOpenForm(false)
            setError(null)
          }}
          className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
        >
          Cancel
        </button>
      </div>
    </div>
  )
}

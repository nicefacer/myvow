'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { formatCurrency } from '@/lib/utils'
import { WITHDRAWAL_ZONE } from '@/lib/money/window'

/**
 * The user's fiat wallet, shown on the Earnings page of every dashboard
 * (owner decision 2026-10-14: what a user earns is shown on Earnings, not My
 * Shop). Everything a user earns lands here once released -- shop sales after
 * the refund hold, coaching sessions and services after the work is done,
 * courses after their hold -- and they withdraw it to their connected bank
 * from here. Nobody is paid straight to a bank. Below the balance: transaction
 * metrics, a six-month in/out chart, and every transaction in and out --
 * wallet entries and card purchases alike -- with filters. Reads /api/wallet,
 * which only ever returns the caller's own money.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
type Balance = {
  availableCents: number
  pendingCents: number
  lifetimeSalesCents: number
  refundedCents: number
  withdrawnCents: number
  adjustedCents: number
  spentCents: number
  nextAvailableAt: string | null
}
type Payouts = {
  ready: boolean
  via: 'counselor' | 'shop' | 'none'
  minWithdrawalCents: number
  /** Whether the weekly withdrawal window is open as of this response. */
  windowOpen: boolean
  /** When it next opens. Null while it is open: only ever show it when it is shut. */
  nextWindowOpensAt: string | null
  history: { id: string; amountCents: number; status: string; createdAt: string }[]
}
type Activity = {
  id: string
  at: string
  direction: 'IN' | 'OUT'
  category: 'earning' | 'purchase' | 'refund' | 'withdrawal' | 'wallet-payment' | 'adjustment'
  label: string
  note: string | null
  amountCents: number
  via: 'wallet' | 'card' | 'bank'
  pending: boolean
}
type Metrics = {
  thisMonth: { inCents: number; outCents: number; netCents: number; count: number }
  allTime: { inCents: number; outCents: number; earnedCents: number; spentCents: number; withdrawnCents: number }
  byMonth: { month: string; inCents: number; outCents: number }[]
}

const CATEGORY_LABEL: Record<Activity['category'], string> = {
  earning: 'Earnings',
  purchase: 'Purchases',
  refund: 'Refunds',
  withdrawal: 'Withdrawals',
  'wallet-payment': 'Paid from wallet',
  adjustment: 'MyVow adjustments',
}
const VIA_LABEL: Record<Activity['via'], string> = { wallet: 'Wallet', card: 'Card', bank: 'Bank' }

/**
 * What a seller reads for each stage of a withdrawal. A withdrawal is asked for,
 * checked against Stripe, approved by a named administrator, and then paid in
 * the Friday run -- so "waiting" and "refused" must never read alike. FAILED and
 * REJECTED both put the money back in the balance, and say so.
 */
const PAYOUT_STATUS: Record<string, { text: string; bad: boolean }> = {
  REQUESTED: { text: 'requested, being checked', bad: false },
  VERIFIED: { text: 'checked, waiting for approval', bad: false },
  AUTHORISED: { text: 'approved, goes out on Friday', bad: false },
  PAID: { text: 'sent', bad: false },
  FAILED: { text: 'could not be sent, returned to your balance', bad: true },
  REJECTED: { text: 'declined by MyVow, returned to your balance', bad: true },
}
/** A status this build does not know yet is shown as in progress, never as a raw enum. */
const payoutStatus = (status: string) => PAYOUT_STATUS[status] ?? { text: 'in progress', bad: false }

/** "Thursday, October 22 at 4:00 PM EDT": in the withdrawal zone, never the browser's. */
const opensAt = (iso: string) =>
  new Intl.DateTimeFormat('en-US', {
    timeZone: WITHDRAWAL_ZONE,
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(new Date(iso))

const cents = (c: number) => formatCurrency(c / 100)
const day = (iso: string) => new Date(iso).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' })

export function WalletPanel() {
  const [data, setData] = useState<{ balance: Balance; activity: Activity[]; metrics: Metrics; payouts: Payouts } | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/wallet', { cache: 'no-store' })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error ?? 'Could not load your wallet.')
      setData(body)
      setLoadError(null)
    } catch (err) {
      setLoadError((err as Error).message)
    }
  }, [])

  useEffect(() => {
    // Back from Stripe onboarding: reconcile first, so a missed webhook does
    // not leave withdrawals closed.
    const back = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('payouts')
    if (back) {
      void fetch('/api/shop/payout-account', { cache: 'no-store' }).finally(() => void load())
    } else {
      void load()
    }
  }, [load])

  if (loadError) return <p role="alert" className="text-sm text-red-700">{loadError}</p>
  if (!data) return <Loader2 className="h-5 w-5 animate-spin text-slate-500" aria-label="Loading your wallet" />

  const { balance, activity, metrics, payouts } = data

  return (
    <div className="space-y-6">
      <section aria-label="Your wallet" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Available to withdraw"
          value={cents(balance.availableCents)}
          hint={balance.availableCents < 0 ? 'Your next earnings repay this first.' : undefined}
        />
        <Stat
          label="On hold"
          value={cents(balance.pendingCents)}
          hint={balance.nextAvailableAt ? `Next available ${day(balance.nextAvailableAt)}` : undefined}
        />
        <Stat
          label="Total earned"
          value={cents(balance.lifetimeSalesCents)}
          hint={balance.refundedCents ? `${cents(balance.refundedCents)} refunded` : undefined}
        />
        <Stat
          label="Withdrawn"
          value={cents(balance.withdrawnCents)}
          hint={
            [
              balance.spentCents ? `${cents(balance.spentCents)} spent in MyVow` : '',
              balance.adjustedCents > 0 ? `${cents(balance.adjustedCents)} debited by MyVow` : '',
              balance.adjustedCents < 0 ? `${cents(-balance.adjustedCents)} credited by MyVow` : '',
            ]
              .filter(Boolean)
              .join(', ') || undefined
          }
        />
      </section>

      <PayoutBox payouts={payouts} availableCents={balance.availableCents} onChanged={load} />

      <section aria-label="Transaction metrics" className="grid gap-3 sm:grid-cols-3">
        <Stat label="In this month" value={cents(metrics.thisMonth.inCents)} hint={`${metrics.thisMonth.count} transactions this month`} />
        <Stat label="Out this month" value={cents(metrics.thisMonth.outCents)} />
        <Stat label="Net this month" value={cents(metrics.thisMonth.netCents)} />
        <Stat label="Earned, all time" value={cents(metrics.allTime.earnedCents)} />
        <Stat label="Spent, all time" value={cents(metrics.allTime.spentCents)} hint="Card purchases and wallet payments" />
        <Stat label="Withdrawn to bank, all time" value={cents(metrics.allTime.withdrawnCents)} />
      </section>

      <MonthChart months={metrics.byMonth} />

      <Transactions rows={activity} />
    </div>
  )
}

function PayoutBox({ payouts, availableCents, onChanged }: { payouts: Payouts; availableCents: number; onChanged: () => void }) {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function setUp() {
    setBusy('setup')
    setError(null)
    try {
      const res = await fetch('/api/shop/payout-account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ returnPath: window.location.pathname }),
      })
      const body = await res.json().catch(() => null)
      if (res.ok && body?.url) {
        window.location.href = body.url
        return
      }
      setError(body?.error ?? 'Could not open payout setup.')
    } catch {
      setError('Could not open payout setup. Please check your connection.')
    } finally {
      setBusy(null)
    }
  }

  async function withdrawAll() {
    setBusy('withdraw')
    setError(null)
    try {
      const res = await fetch('/api/shop/withdraw', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      const body = await res.json().catch(() => null)
      if (!res.ok) setError(body?.error ?? 'The withdrawal did not go through.')
      onChanged()
    } catch {
      setError('The withdrawal did not go through. Please check your connection.')
    } finally {
      setBusy(null)
    }
  }

  // A greyed-out button is a courtesy: the server refuses an out-of-window request too.
  const canWithdraw = payouts.ready && payouts.windowOpen && availableCents >= payouts.minWithdrawalCents
  return (
    <section aria-labelledby="payouts-heading" className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
      <h2 id="payouts-heading" className="font-semibold text-slate-900">
        Withdraw your earnings
      </h2>
      {!payouts.ready ? (
        <>
          <p className="text-sm text-slate-600">
            {payouts.via === 'none'
              ? 'You can sell without one, but to withdraw you need a payout account. Stripe holds your bank details; MyVow never sees them.'
              : 'Stripe is still checking your payout details. Finish setup to withdraw.'}
          </p>
          <button
            type="button"
            onClick={setUp}
            disabled={busy !== null}
            className="rounded-lg bg-mv-plum px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            {busy === 'setup' ? 'Opening Stripe' : payouts.via === 'none' ? 'Set up payouts' : 'Finish payout setup'}
          </button>
        </>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={withdrawAll}
            disabled={busy !== null || !canWithdraw}
            className="rounded-lg bg-mv-plum px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            {busy === 'withdraw' ? 'Requesting' : `Withdraw ${cents(Math.max(0, availableCents))}`}
          </button>
          {!payouts.windowOpen && (
            // nextWindowOpensAt is the next opening AFTER now: this is the only branch that may show it.
            <p className="text-sm text-slate-500">
              {payouts.nextWindowOpensAt
                ? `Withdrawals open ${opensAt(payouts.nextWindowOpensAt)}.`
                : 'Withdrawals are closed right now.'}
            </p>
          )}
          {availableCents < payouts.minWithdrawalCents && (
            <p className="text-sm text-slate-500">
              {availableCents < 0
                ? 'Your wallet is below zero (a refund or an amount owed to MyVow); new earnings repay it first.'
                : `Withdrawals start at ${cents(payouts.minWithdrawalCents)}.`}
            </p>
          )}
        </div>
      )}
      {payouts.history.length > 0 && (
        <ul className="divide-y divide-slate-100 text-sm">
          {payouts.history.map((p) => (
            <li key={p.id} className="flex justify-between py-1.5">
              <span className="text-slate-600">{day(p.createdAt)}</span>
              <span className="tabular-nums">
                {cents(p.amountCents)}{' '}
                <span className={payoutStatus(p.status).bad ? 'text-red-700' : 'text-slate-500'}>{payoutStatus(p.status).text}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <div role="alert" className="text-sm text-red-700 empty:hidden">
        {error}
      </div>
    </section>
  )
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="text-xl font-semibold tabular-nums text-slate-900">{value}</p>
      {hint && <p className="text-xs text-slate-500">{hint}</p>}
    </div>
  )
}

/** In vs out for the last six months, as paired bars. */
function MonthChart({ months }: { months: Metrics['byMonth'] }) {
  const max = Math.max(1, ...months.map((m) => Math.max(m.inCents, m.outCents)))
  const label = (key: string) => {
    const [y, m] = key.split('-').map(Number)
    return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en', { month: 'short', timeZone: 'UTC' })
  }
  return (
    <section aria-labelledby="month-chart-heading" className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="month-chart-heading" className="font-semibold text-slate-900">
          In and out, last six months
        </h2>
        <p className="flex gap-4 text-xs text-slate-500">
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" aria-hidden="true" /> In
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-rose-400" aria-hidden="true" /> Out
          </span>
        </p>
      </div>
      <ul className="mt-4 grid grid-cols-6 items-end gap-2" style={{ height: 140 }}>
        {months.map((m) => (
          <li
            key={m.month}
            className="flex h-full flex-col justify-end"
            aria-label={`${label(m.month)}: in ${cents(m.inCents)}, out ${cents(m.outCents)}`}
          >
            <div className="flex flex-1 items-end justify-center gap-1">
              <div className="w-3 rounded-t bg-emerald-500 sm:w-4" style={{ height: `${(m.inCents / max) * 100}%` }} title={`In ${cents(m.inCents)}`} />
              <div className="w-3 rounded-t bg-rose-400 sm:w-4" style={{ height: `${(m.outCents / max) * 100}%` }} title={`Out ${cents(m.outCents)}`} />
            </div>
            <p className="mt-1 text-center text-xs text-slate-500">{label(m.month)}</p>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Every transaction in and out, with filters by type, direction and date. */
function Transactions({ rows }: { rows: Activity[] }) {
  const [category, setCategory] = useState<'all' | Activity['category']>('all')
  const [direction, setDirection] = useState<'all' | 'IN' | 'OUT'>('all')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')

  const shown = rows.filter((r) => {
    if (category !== 'all' && r.category !== category) return false
    if (direction !== 'all' && r.direction !== direction) return false
    const d = r.at.slice(0, 10)
    if (from && d < from) return false
    if (to && d > to) return false
    return true
  })
  const inSum = shown.filter((r) => r.direction === 'IN').reduce((sum, r) => sum + r.amountCents, 0)
  const outSum = shown.filter((r) => r.direction === 'OUT').reduce((sum, r) => sum + r.amountCents, 0)
  const field = 'rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm'

  return (
    <section aria-labelledby="transactions-heading" className="space-y-3">
      <h2 id="transactions-heading" className="text-lg font-semibold text-slate-900">
        All transactions
      </h2>
      <div className="flex flex-wrap items-end gap-3 text-sm">
        <label className="flex flex-col gap-1">
          <span className="text-xs text-slate-500">Type</span>
          <select className={field} value={category} onChange={(e) => setCategory(e.target.value as typeof category)}>
            <option value="all">All types</option>
            {(Object.keys(CATEGORY_LABEL) as Activity['category'][]).map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABEL[c]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-slate-500">Direction</span>
          <select className={field} value={direction} onChange={(e) => setDirection(e.target.value as typeof direction)}>
            <option value="all">In and out</option>
            <option value="IN">Money in</option>
            <option value="OUT">Money out</option>
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-slate-500">From</span>
          <input type="date" className={field} value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-slate-500">To</span>
          <input type="date" className={field} value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <p className="ml-auto text-xs text-slate-500">
          {shown.length} shown &middot; in {cents(inSum)} &middot; out {cents(outSum)}
        </p>
      </div>
      {shown.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-200 px-4 py-3 text-sm text-slate-500">No transactions match.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead className="border-b text-left text-slate-500">
              <tr>
                <th className="px-4 py-2 font-medium">Date</th>
                <th className="px-4 py-2 font-medium">Transaction</th>
                <th className="px-4 py-2 font-medium">Detail</th>
                <th className="px-4 py-2 font-medium">Via</th>
                <th className="px-4 py-2 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shown.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap px-4 py-2 text-slate-600">{day(r.at)}</td>
                  <td className="px-4 py-2 text-slate-900">
                    {r.label}
                    {r.pending && <span className="ml-2 rounded bg-amber-50 px-1.5 py-0.5 text-xs text-amber-700">On hold</span>}
                  </td>
                  <td className="px-4 py-2 text-slate-500">{r.note ?? '--'}</td>
                  <td className="px-4 py-2 text-slate-500">{VIA_LABEL[r.via]}</td>
                  <td
                    className={`whitespace-nowrap px-4 py-2 text-right tabular-nums ${r.direction === 'OUT' ? 'text-rose-700' : 'text-emerald-700'}`}
                  >
                    {r.direction === 'OUT' ? '-' : '+'}
                    {cents(r.amountCents)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

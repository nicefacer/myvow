'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { formatCurrency } from '@/lib/utils'

/**
 * The user's fiat wallet, shown on the Earnings page of every dashboard
 * (owner decision 2026-10-14: what a user earns is shown on Earnings, not My
 * Shop). Everything a user earns lands here once released -- shop sales after
 * the refund hold, coaching sessions and services after the work is done,
 * courses after their hold -- and they withdraw it to their connected bank
 * from here. Nobody is paid straight to a bank. Reads /api/wallet, which only
 * ever returns the caller's own wallet.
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
  history: { id: string; amountCents: number; status: string; createdAt: string }[]
}
type Entry = { id: string; kind: string; amountCents: number; note: string | null; availableAt: string; createdAt: string }

const KIND_LABEL: Record<string, string> = {
  SALE: 'Shop sale',
  SESSION_EARNING: 'Session released from escrow',
  COURSE_EARNING: 'Course sale released',
  SERVICE_EARNING: 'Service order released',
  REFUND: 'Shop refund',
  EARNING_REVERSAL: 'Refunded after release',
  WITHDRAWAL: 'Withdrawal to bank',
  WITHDRAWAL_RETURN: 'Withdrawal returned',
  ADMIN_DEBIT: 'Debited by MyVow',
  ADMIN_CREDIT: 'Credited by MyVow',
  PAYMENT: 'Paid from wallet',
}

const cents = (c: number) => formatCurrency(c / 100)
const day = (iso: string) => new Date(iso).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' })

export function WalletPanel() {
  const [data, setData] = useState<{ balance: Balance; history: Entry[]; payouts: Payouts } | null>(null)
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
  if (!data) return <Loader2 className="h-5 w-5 animate-spin text-slate-400" aria-label="Loading your wallet" />

  const { balance, history, payouts } = data
  const now = Date.now()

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

      <section aria-labelledby="wallet-history-heading" className="space-y-3">
        <h2 id="wallet-history-heading" className="text-lg font-semibold text-slate-900">
          Wallet history
        </h2>
        {history.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 px-4 py-3 text-sm text-slate-500">No wallet activity yet.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-sm">
              <thead className="border-b text-left text-slate-500">
                <tr>
                  <th className="px-4 py-2 font-medium">Date</th>
                  <th className="px-4 py-2 font-medium">What</th>
                  <th className="px-4 py-2 font-medium">Note</th>
                  <th className="px-4 py-2 font-medium">Available</th>
                  <th className="px-4 py-2 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {history.map((e) => (
                  <tr key={e.id}>
                    <td className="px-4 py-2 text-slate-600">{day(e.createdAt)}</td>
                    <td className="px-4 py-2 text-slate-900">{KIND_LABEL[e.kind] ?? e.kind}</td>
                    <td className="px-4 py-2 text-slate-500">{e.note ?? '--'}</td>
                    <td className="px-4 py-2 text-slate-500">{new Date(e.availableAt).getTime() <= now ? 'Now' : day(e.availableAt)}</td>
                    <td className={`px-4 py-2 text-right tabular-nums ${e.amountCents < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                      {e.amountCents < 0 ? '-' : '+'}
                      {cents(Math.abs(e.amountCents))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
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

  const canWithdraw = payouts.ready && availableCents >= payouts.minWithdrawalCents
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
            {busy === 'withdraw' ? 'Sending' : `Withdraw ${cents(Math.max(0, availableCents))}`}
          </button>
          {!canWithdraw && (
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
                <span className={p.status === 'FAILED' ? 'text-red-700' : 'text-slate-500'}>
                  {p.status === 'PAID' ? 'sent' : p.status === 'FAILED' ? 'failed, returned to balance' : 'processing'}
                </span>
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

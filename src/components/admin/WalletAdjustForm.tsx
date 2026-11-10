'use client'

import { useState } from 'react'
import { TableScroll } from '@/components/ui/table-scroll'

/**
 * Admin: look up a user's fiat wallet by email, then debit money they owe
 * MyVow or credit a correction. Two steps, like the fee forms: review, then
 * confirm. A debit may take the wallet negative; the user's next earnings
 * repay it first.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
type Entry = { id: string; kind: string; amountCents: number; note: string | null; availableAt: string; createdAt: string }
type Snapshot = {
  user: { id: string; name: string; email: string | null }
  balance: { availableCents: number; pendingCents: number; adjustedCents: number; spentCents: number; withdrawnCents: number }
  history: Entry[]
}

const KIND_LABEL: Record<string, string> = {
  SALE: 'Sale',
  REFUND: 'Refund',
  WITHDRAWAL: 'Withdrawal',
  WITHDRAWAL_RETURN: 'Withdrawal returned',
  ADMIN_DEBIT: 'Debited by MyVow',
  ADMIN_CREDIT: 'Credited by MyVow',
  PAYMENT: 'Paid from wallet',
}

const money = (cents: number) => `${cents < 0 ? '-' : ''}$${(Math.abs(cents) / 100).toFixed(2)}`

export function WalletAdjustForm() {
  const [email, setEmail] = useState('')
  const [wallet, setWallet] = useState<Snapshot | null>(null)
  const [direction, setDirection] = useState<'DEBIT' | 'CREDIT'>('DEBIT')
  const [value, setValue] = useState('')
  const [note, setNote] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)

  function cents(): number | null {
    const v = value.trim()
    if (!/^\d{1,6}(\.\d{1,2})?$/.test(v)) return null
    const n = Math.round(Number(v) * 100)
    return n >= 1 && n <= 10_000_000 ? n : null
  }

  async function lookUp(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    setSaved(null)
    setConfirming(false)
    try {
      const res = await fetch(`/api/admin/wallets?email=${encodeURIComponent(email.trim())}`)
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        setWallet(null)
        setError(data?.error ?? 'That wallet could not be loaded.')
        return
      }
      setWallet(data)
    } finally {
      setBusy(false)
    }
  }

  function review(event: React.FormEvent) {
    event.preventDefault()
    setSaved(null)
    if (cents() === null) return setError('Enter an amount in dollars, e.g. 25 or 25.50.')
    if (note.trim().length < 5) return setError('Give a reason the user will understand.')
    setError(null)
    setConfirming(true)
  }

  async function save() {
    const amountCents = cents()
    if (!wallet || amountCents === null || busy) return
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/admin/wallets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), direction, amountCents, note: note.trim() }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        setError(data?.error ?? 'The wallet was not changed.')
        return
      }
      setWallet(data)
      setSaved(`${direction === 'DEBIT' ? 'Debited' : 'Credited'} ${money(amountCents)}. The user has been notified.`)
      setValue('')
      setNote('')
      setConfirming(false)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <form onSubmit={lookUp} className="flex max-w-xl gap-2">
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="user@example.com"
          aria-label="User email"
          className="flex-1 rounded-md border px-3 py-2 text-sm"
        />
        <button type="submit" disabled={busy} className="rounded-md bg-slate-900 px-4 py-2 text-sm text-white disabled:opacity-50">
          Find wallet
        </button>
      </form>

      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      {saved ? <p className="text-sm text-green-700">{saved}</p> : null}

      {wallet ? (
        <div className="space-y-6">
          <div className="rounded-lg border p-4">
            <p className="font-medium">{wallet.user.name}</p>
            <p className="text-xs text-slate-500">{wallet.user.email}</p>
            <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <div>
                <dt className="text-xs text-slate-500">Available</dt>
                <dd className={wallet.balance.availableCents < 0 ? 'font-semibold text-red-600' : 'font-semibold'}>
                  {money(wallet.balance.availableCents)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">On hold</dt>
                <dd>{money(wallet.balance.pendingCents)}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Net adjusted by MyVow</dt>
                <dd>{money(wallet.balance.adjustedCents)}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Withdrawn</dt>
                <dd>{money(wallet.balance.withdrawnCents)}</dd>
              </div>
            </dl>
          </div>

          <form onSubmit={review} className="max-w-xl space-y-3 rounded-lg border p-4">
            <div className="flex gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input type="radio" checked={direction === 'DEBIT'} onChange={() => { setDirection('DEBIT'); setConfirming(false) }} />
                Debit (the user owes MyVow)
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" checked={direction === 'CREDIT'} onChange={() => { setDirection('CREDIT'); setConfirming(false) }} />
                Credit (a correction)
              </label>
            </div>
            <input
              inputMode="decimal"
              value={value}
              onChange={(e) => { setValue(e.target.value); setConfirming(false) }}
              placeholder="Amount in dollars"
              aria-label="Amount in dollars"
              className="w-full rounded-md border px-3 py-2 text-sm"
            />
            <textarea
              value={note}
              onChange={(e) => { setNote(e.target.value); setConfirming(false) }}
              maxLength={300}
              rows={2}
              placeholder="Reason (the user sees this)"
              aria-label="Reason"
              className="w-full rounded-md border px-3 py-2 text-sm"
            />
            {confirming && cents() !== null ? (
              <div className="rounded-md bg-amber-50 p-3 text-sm">
                <p>
                  {direction === 'DEBIT' ? 'Take' : 'Add'} {money(cents() as number)} {direction === 'DEBIT' ? 'from' : 'to'}{' '}
                  {wallet.user.name}&rsquo;s wallet. Available afterwards:{' '}
                  {money(wallet.balance.availableCents + (direction === 'DEBIT' ? -1 : 1) * (cents() as number))}.
                </p>
                <div className="mt-2 flex gap-2">
                  <button type="button" onClick={save} disabled={busy} className="rounded-md bg-slate-900 px-3 py-1.5 text-white disabled:opacity-50">
                    Confirm
                  </button>
                  <button type="button" onClick={() => setConfirming(false)} className="rounded-md border px-3 py-1.5">
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <button type="submit" className="rounded-md bg-slate-900 px-4 py-2 text-sm text-white">
                Review
              </button>
            )}
          </form>

          <div>
            <h2 className="font-serif text-lg">History</h2>
            {wallet.history.length === 0 ? (
              <p className="mt-2 text-sm text-slate-500">No wallet activity yet.</p>
            ) : (
              <TableScroll label="Table"><table className="mt-3 w-full max-w-3xl text-sm">
                <thead>
                  <tr className="border-b text-left text-xs uppercase text-slate-500">
                    <th className="py-2">Date</th>
                    <th>What</th>
                    <th className="text-right">Amount</th>
                    <th className="pl-4">Note</th>
                  </tr>
                </thead>
                <tbody>
                  {wallet.history.map((e) => (
                    <tr key={e.id} className="border-b">
                      <td className="py-2">{new Date(e.createdAt).toLocaleDateString()}</td>
                      <td>{KIND_LABEL[e.kind] ?? e.kind}</td>
                      <td className={e.amountCents < 0 ? 'text-right text-red-600' : 'text-right'}>{money(e.amountCents)}</td>
                      <td className="pl-4 text-slate-600">{e.note ?? '--'}</td>
                    </tr>
                  ))}
                </tbody>
              </table></TableScroll>
            )}
          </div>
        </div>
      ) : null}
    </div>
  )
}

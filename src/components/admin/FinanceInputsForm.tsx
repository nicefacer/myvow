'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { formatCurrency } from '@/lib/utils'
import type { FinanceInputDraft } from '@/lib/analytics/finance-inputs'
import type { MeasuredBurn } from '@/lib/analytics/finance-metrics'
import { TableScroll } from '@/components/ui/table-scroll'

/**
 * Where the burn rate inputs are entered.
 *
 * Two panels, because they are two different kinds of claim. The left is what
 * we expect to spend each month -- saving it retires the previous version
 * rather than editing it, so a report printed last month stays reproducible.
 * The right is what the bank actually held on a date, and two of those a week
 * apart give a burn rate that cannot omit a cost nobody entered.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

export interface FinanceInputsHistoryRow {
  id: string
  effectiveFrom: string
  retiredAt: string | null
  note: string | null
}

export interface CashSnapshotRow {
  id: string
  observedOn: string
  cashOnHand: number
  note: string | null
}

interface FieldSpec {
  key: keyof FinanceInputDraft
  label: string
  hint: string
  /** What the number is in, shown as a suffix so nobody guesses. */
  unit: '$/mo' | '$' | '$/conversation' | '%' | 'days'
  step: string
}

/**
 * Every field says what it feeds, because an admin typing a figure should know
 * which number on the report it moves. A cost entered here that nobody
 * recognises later is how the derived burn rate drifts from the bank.
 */
const FIELDS: FieldSpec[] = [
  {
    key: 'cashOnHand',
    label: 'Cash on hand',
    hint: 'Operating balance. Feeds runway. A dated bank reading on the right supersedes this.',
    unit: '$',
    step: '0.01',
  },
  {
    key: 'monthlyInfrastructure',
    label: 'Infrastructure',
    hint: 'Hosting, database, storage, CDN, Key Vault. Counts as COGS, so it sets gross margin.',
    unit: '$/mo',
    step: '0.01',
  },
  {
    key: 'aiCostPerConversation',
    label: 'Inference per conversation',
    hint: 'Model cost for one AI conversation. Multiplied by the real conversation count, so this line grows with usage.',
    unit: '$/conversation',
    step: '0.001',
  },
  {
    key: 'monthlyTooling',
    label: 'Tooling and software',
    hint: 'Seats: email, analytics, error tracking, CI, design. Operating expense, below the gross margin line.',
    unit: '$/mo',
    step: '0.01',
  },
  {
    key: 'monthlyMarketingSpend',
    label: 'Marketing spend',
    hint: 'Paid acquisition, content, church outreach. Feeds CAC directly.',
    unit: '$/mo',
    step: '0.01',
  },
  {
    key: 'monthlyProfessionalServices',
    label: 'Professional services',
    hint: 'Legal, accounting, insurance, HIPAA and compliance advisory.',
    unit: '$/mo',
    step: '0.01',
  },
  {
    key: 'payrollSalesMarketingSharePercent',
    label: 'Sales share of payroll',
    hint: 'Share of payroll that is acquisition work. Without it CAC understates by roughly half.',
    unit: '%',
    step: '1',
  },
  {
    key: 'physicalGoodsCogsRatioPercent',
    label: 'Physical goods cost',
    hint: 'What stock costs as a share of its shelf price.',
    unit: '%',
    step: '1',
  },
  {
    key: 'supplierPaymentTermDays',
    label: 'Supplier payment terms',
    hint: 'Days taken to pay an invoice. The supplier leg of DPO in the cash conversion cycle.',
    unit: 'days',
    step: '1',
  },
]

function todayIso(): string {
  return new Date().toISOString().slice(0, 10)
}

export function FinanceInputsForm({
  current,
  usingDefaults,
  effectiveFrom,
  history,
  snapshots,
  measured,
}: {
  current: FinanceInputDraft
  usingDefaults: boolean
  effectiveFrom: string | null
  history: FinanceInputsHistoryRow[]
  snapshots: CashSnapshotRow[]
  measured: MeasuredBurn | null
}) {
  const router = useRouter()
  const [, startTransition] = useTransition()

  const [draft, setDraft] = useState<Record<keyof FinanceInputDraft, string>>(() => {
    const seeded = {} as Record<keyof FinanceInputDraft, string>
    for (const field of FIELDS) seeded[field.key] = String(current[field.key])
    return seeded
  })
  const [note, setNote] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [savingInputs, setSavingInputs] = useState(false)
  const [inputsError, setInputsError] = useState<string | null>(null)
  const [inputsSaved, setInputsSaved] = useState<string | null>(null)

  const [observedOn, setObservedOn] = useState(todayIso())
  const [balance, setBalance] = useState('')
  const [balanceNote, setBalanceNote] = useState('')
  const [savingBalance, setSavingBalance] = useState(false)
  const [balanceError, setBalanceError] = useState<string | null>(null)
  const [balanceSaved, setBalanceSaved] = useState<string | null>(null)

  /** Null when any field is not a usable number, so nothing half-parsed is sent. */
  function parseDraft(): FinanceInputDraft | null {
    const out = {} as FinanceInputDraft
    for (const field of FIELDS) {
      const raw = draft[field.key].trim()
      if (raw === '') return null
      const value = Number(raw)
      if (!Number.isFinite(value) || value < 0) return null
      if (field.unit === '%' && value > 100) return null
      out[field.key] = value
    }
    return out
  }

  const parsed = parseDraft()

  const changedFields = parsed
    ? FIELDS.filter((f) => parsed[f.key] !== current[f.key])
    : []

  function review(event: React.FormEvent) {
    event.preventDefault()
    setInputsSaved(null)
    if (!parsed) {
      setInputsError(
        'Every field needs a number: costs are zero or more, and the two shares are percentages from 0 to 100.'
      )
      return
    }
    if (changedFields.length === 0 && !usingDefaults) {
      setInputsError('Nothing has changed.')
      return
    }
    setInputsError(null)
    setConfirming(true)
  }

  async function saveInputs() {
    if (!parsed || savingInputs) return
    setSavingInputs(true)
    setInputsError(null)
    try {
      const res = await fetch('/api/admin/finance-inputs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...parsed, ...(note.trim() ? { note: note.trim() } : {}) }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => null)
        setInputsError(data?.error ?? 'The inputs were not saved. Please try again.')
        return
      }
      setInputsSaved(
        'Saved. The report now uses these figures, and the previous version is kept in the history below.'
      )
      setNote('')
      setConfirming(false)
      startTransition(() => router.refresh())
    } catch {
      setInputsError('The inputs were not saved. Check your connection and try again.')
    } finally {
      setSavingInputs(false)
    }
  }

  async function saveBalance(event: React.FormEvent) {
    event.preventDefault()
    setBalanceSaved(null)
    const value = Number(balance.trim())
    if (balance.trim() === '' || !Number.isFinite(value) || value < 0) {
      setBalanceError('Enter the balance as a number, for example 250000.')
      return
    }
    setBalanceError(null)
    setSavingBalance(true)
    try {
      const res = await fetch('/api/admin/cash-position', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          observedOn,
          cashOnHand: value,
          ...(balanceNote.trim() ? { note: balanceNote.trim() } : {}),
        }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => null)
        setBalanceError(data?.error ?? 'The reading was not saved. Please try again.')
        return
      }
      const data = await res.json().catch(() => null)
      setBalanceSaved(
        data?.corrected
          ? 'The reading for that date was corrected.'
          : 'Reading saved. Two readings a week apart give a measured burn rate.'
      )
      setBalance('')
      setBalanceNote('')
      startTransition(() => router.refresh())
    } catch {
      setBalanceError('The reading was not saved. Check your connection and try again.')
    } finally {
      setSavingBalance(false)
    }
  }

  const money = (n: number) => formatCurrency(n)
  const unitLabel = (field: FieldSpec, value: number) =>
    field.unit === '%'
      ? `${value}%`
      : field.unit === 'days'
        ? `${value} days`
        : money(value)

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {/* ---- What we expect to spend ---- */}
      <Card className="border-t-4 border-t-plum-800">
        <CardHeader className="pb-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <CardTitle className="text-base font-semibold text-gray-900">
                Monthly cost inputs
              </CardTitle>
              <p className="mt-1 text-xs text-gray-500">
                What the platform cannot observe about itself. Saving inserts a new version
                and retires the current one, so an earlier report stays reproducible.
              </p>
            </div>
            {usingDefaults ? (
              <Badge variant="warning" className="shrink-0 text-[11px] uppercase">
                Defaults
              </Badge>
            ) : (
              <Badge variant="success" className="shrink-0 text-[11px] uppercase">
                Entered
              </Badge>
            )}
          </div>
        </CardHeader>

        <CardContent>
          {usingDefaults ? (
            <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">
              Nobody has entered these yet, so the report is running on the built-in
              defaults. Every margin, the burn rate and the runway on the FinanceReport page
              are placeholders until this form is saved once.
            </p>
          ) : effectiveFrom ? (
            <p className="mb-4 text-xs text-gray-500">
              In force since {new Date(effectiveFrom).toLocaleDateString()}.
            </p>
          ) : null}

          <form onSubmit={review} className="space-y-3">
            {FIELDS.map((field) => (
              <label key={field.key} className="block">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-medium text-gray-700">{field.label}</span>
                  <span className="text-[11px] uppercase tracking-wide text-gray-500">
                    {field.unit}
                  </span>
                </span>
                <input
                  type="number"
                  min="0"
                  step={field.step}
                  value={draft[field.key]}
                  onChange={(e) => {
                    setDraft((d) => ({ ...d, [field.key]: e.target.value }))
                    setConfirming(false)
                  }}
                  required
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums"
                />
                <span className="mt-1 block text-[11px] leading-relaxed text-gray-500">
                  {field.hint}
                </span>
              </label>
            ))}

            <label className="block">
              <span className="text-sm font-medium text-gray-700">
                Reason (kept in the history)
              </span>
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={300}
                placeholder="October invoices, new inference pricing"
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </label>

            {confirming && parsed ? (
              <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                <p className="font-medium">
                  {changedFields.length === 0
                    ? 'Save these figures as the first entered version?'
                    : `Change ${changedFields.length} ${changedFields.length === 1 ? 'figure' : 'figures'}?`}
                </p>
                {changedFields.length > 0 ? (
                  <ul className="space-y-0.5 text-xs">
                    {changedFields.map((f) => (
                      <li key={f.key}>
                        {f.label}: {unitLabel(f, current[f.key])} to{' '}
                        <strong>{unitLabel(f, parsed[f.key])}</strong>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <p className="text-xs">
                  Every margin, the burn rate and the runway on this page are recomputed from
                  them.
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={saveInputs}
                    disabled={savingInputs}
                    className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    {savingInputs ? 'Saving' : 'Yes, save them'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirming(false)}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="submit"
                className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white"
              >
                Review changes
              </button>
            )}

            <div role="alert" className="text-sm text-red-700 empty:hidden">
              {inputsError}
            </div>
            <p role="status" className="text-sm text-emerald-700 empty:hidden">
              {inputsSaved}
            </p>
          </form>

          {history.length > 0 ? (
            <div className="mt-6 border-t pt-4">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                Version history
              </h3>
              <TableScroll label="Table"><table className="mt-2 w-full text-xs">
                <thead>
                  <tr className="border-b text-left text-[11px] uppercase text-gray-500">
                    <th className="py-1.5">From</th>
                    <th>Retired</th>
                    <th>Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((row) => (
                    <tr key={row.id} className="border-b last:border-0">
                      <td className="py-1.5">
                        {new Date(row.effectiveFrom).toLocaleDateString()}
                      </td>
                      <td className="text-gray-500">
                        {row.retiredAt
                          ? new Date(row.retiredAt).toLocaleDateString()
                          : 'In force'}
                      </td>
                      <td className="text-gray-600">{row.note ?? '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table></TableScroll>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* ---- What the bank actually said ---- */}
      <Card className="border-t-4 border-t-leaf-500">
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold text-gray-900">
            Bank readings
          </CardTitle>
          <p className="mt-1 text-xs text-gray-500">
            The operating balance on a date. Two readings a week apart give a burn rate
            measured from the account rather than summed from the costs above -- it cannot
            miss a cost nobody entered.
          </p>
        </CardHeader>

        <CardContent>
          {measured ? (
            <div className="mb-4 space-y-1 rounded-lg border border-leaf-200 bg-leaf-50/60 p-3 text-xs">
              <p className="font-semibold text-leaf-700">Measured burn</p>
              <p className="text-lg font-bold tabular-nums text-gray-900">
                {money(measured.netBurnMonthly)}/mo
              </p>
              <p className="leading-relaxed text-gray-600">
                {money(measured.from.cashOnHand)} on{' '}
                {new Date(measured.from.observedOn).toLocaleDateString()} to{' '}
                {money(measured.to.cashOnHand)} on{' '}
                {new Date(measured.to.observedOn).toLocaleDateString()} --{' '}
                {measured.daysBetween} days across {measured.snapshotCount} readings.
              </p>
            </div>
          ) : (
            <p className="mb-4 rounded-lg border bg-gray-50 p-3 text-xs leading-relaxed text-gray-600">
              {snapshots.length === 0
                ? 'No readings yet. Burn rate is derived from the cost inputs until there are two readings at least a week apart.'
                : snapshots.length === 1
                  ? 'One reading so far. A second, at least a week later, turns this into a measured burn rate.'
                  : 'The readings so far are less than a week apart, which annualises into noise rather than a burn rate.'}
            </p>
          )}

          <form onSubmit={saveBalance} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="text-sm font-medium text-gray-700">Date read</span>
                <input
                  type="date"
                  value={observedOn}
                  max={todayIso()}
                  onChange={(e) => setObservedOn(e.target.value)}
                  required
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </label>
              <label className="block">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-medium text-gray-700">Balance</span>
                  <span className="text-[11px] uppercase tracking-wide text-gray-500">$</span>
                </span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={balance}
                  onChange={(e) => setBalance(e.target.value)}
                  placeholder="250000.00"
                  required
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums"
                />
              </label>
            </div>
            <label className="block">
              <span className="text-sm font-medium text-gray-700">Note (optional)</span>
              <input
                value={balanceNote}
                onChange={(e) => setBalanceNote(e.target.value)}
                maxLength={300}
                placeholder="After the October payroll run"
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </label>

            <p className="text-[11px] leading-relaxed text-gray-500">
              Re-entering a date corrects that reading rather than adding a second one: two
              balances for one date would make the burn between any two dates ambiguous.
            </p>

            <button
              type="submit"
              disabled={savingBalance}
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {savingBalance ? 'Saving' : 'Record reading'}
            </button>

            <div role="alert" className="text-sm text-red-700 empty:hidden">
              {balanceError}
            </div>
            <p role="status" className="text-sm text-emerald-700 empty:hidden">
              {balanceSaved}
            </p>
          </form>

          {snapshots.length > 0 ? (
            <div className="mt-6 border-t pt-4">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                Recorded readings
              </h3>
              <TableScroll label="Table"><table className="mt-2 w-full text-xs">
                <thead>
                  <tr className="border-b text-left text-[11px] uppercase text-gray-500">
                    <th className="py-1.5">Date</th>
                    <th className="text-right">Balance</th>
                    <th>Note</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshots.map((row) => (
                    <tr key={row.id} className="border-b last:border-0">
                      <td className="py-1.5">
                        {new Date(row.observedOn).toLocaleDateString()}
                      </td>
                      <td className="text-right tabular-nums">{money(row.cashOnHand)}</td>
                      <td className="text-gray-600">{row.note ?? '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table></TableScroll>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  )
}

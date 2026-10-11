'use client'

import { useState } from 'react'
import { Pencil, Trash2 } from 'lucide-react'
import { formatPriceCents } from '@/lib/coach-products/pricing'

export interface SessionRow {
  id: string
  title: string
  description: string | null
  priceCents: number
  currency: string
  pricingModel: string
  durationMinutes: number | null
  durationLabel: string | null
  deliveryMode: string
  sortOrder: number
  isListed: boolean
}

// SLIDING_SCALE and PACKAGE are rejected by the API: they need price bounds or a
// session count that this form does not collect.
const PRICING_MODELS = [
  { value: 'FIXED', label: 'Fixed price' },
  { value: 'INTRO', label: 'Introductory offer' },
  { value: 'RETAINER', label: 'Retainer' },
] as const

const DELIVERY_MODES = [
  { value: 'VIDEO', label: 'Video call' },
  { value: 'IN_PERSON', label: 'In person' },
  { value: 'ASYNC', label: 'Messages (async)' },
] as const

const FIELD =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-plum-500'

interface FormState {
  title: string
  amount: string
  currency: string
  pricingModel: string
  minutes: string
  durationLabel: string
  deliveryMode: string
}

const EMPTY: FormState = {
  title: '',
  amount: '',
  currency: 'USD',
  pricingModel: 'FIXED',
  minutes: '',
  durationLabel: '',
  deliveryMode: 'VIDEO',
}

function fromRow(row: SessionRow): FormState {
  return {
    title: row.title,
    amount: (row.priceCents / 100).toFixed(2),
    currency: row.currency,
    pricingModel: row.pricingModel,
    minutes: row.durationMinutes === null ? '' : String(row.durationMinutes),
    durationLabel: row.durationLabel ?? '',
    deliveryMode: row.deliveryMode,
  }
}

function describe(row: SessionRow): string {
  if (row.durationLabel) return row.durationLabel
  if (row.durationMinutes) return `${row.durationMinutes} min`
  return 'No duration set'
}

/** Builds the API body, or an error sentence. Price is always integer cents. */
function toBody(form: FormState): { body: Record<string, unknown> } | { error: string } {
  const title = form.title.trim()
  if (!title) return { error: 'Give the session a title.' }
  const amount = Number(form.amount)
  if (form.amount.trim() === '' || !Number.isFinite(amount) || amount < 0) {
    return { error: 'Enter a price of zero or more.' }
  }
  let durationMinutes: number | null = null
  if (form.minutes.trim() !== '') {
    const m = Number(form.minutes)
    if (!Number.isInteger(m) || m < 1) return { error: 'Minutes must be a whole number.' }
    durationMinutes = m
  }
  return {
    body: {
      title,
      priceCents: Math.round(Number(form.amount) * 100),
      currency: form.currency.trim().toUpperCase(),
      pricingModel: form.pricingModel,
      durationMinutes,
      durationLabel: form.durationLabel.trim() || null,
      deliveryMode: form.deliveryMode,
    },
  }
}

function SessionForm({
  form,
  setForm,
  existingModel,
}: {
  form: FormState
  setForm: (next: FormState) => void
  existingModel?: string
}) {
  const set = (key: keyof FormState) => (value: string) => setForm({ ...form, [key]: value })
  const legacyModel =
    existingModel && !PRICING_MODELS.some((m) => m.value === existingModel) ? existingModel : null
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="block text-sm sm:col-span-2">
        <span className="mb-1 block font-medium text-slate-700">Title</span>
        <input
          className={FIELD}
          maxLength={160}
          value={form.title}
          onChange={(e) => set('title')(e.target.value)}
        />
      </label>
      <label className="block text-sm">
        <span className="mb-1 block font-medium text-slate-700">Price</span>
        <input
          className={FIELD}
          inputMode="decimal"
          placeholder="75.00"
          value={form.amount}
          onChange={(e) => set('amount')(e.target.value)}
        />
      </label>
      <label className="block text-sm">
        <span className="mb-1 block font-medium text-slate-700">Currency</span>
        <input
          className={FIELD}
          maxLength={3}
          value={form.currency}
          onChange={(e) => set('currency')(e.target.value)}
        />
      </label>
      <label className="block text-sm">
        <span className="mb-1 block font-medium text-slate-700">Pricing</span>
        <select
          className={FIELD}
          value={form.pricingModel}
          onChange={(e) => set('pricingModel')(e.target.value)}
        >
          {legacyModel && (
            <option value={legacyModel} disabled>
              {legacyModel} (not editable here)
            </option>
          )}
          {PRICING_MODELS.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm">
        <span className="mb-1 block font-medium text-slate-700">Delivery</span>
        <select
          className={FIELD}
          value={form.deliveryMode}
          onChange={(e) => set('deliveryMode')(e.target.value)}
        >
          {DELIVERY_MODES.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm">
        <span className="mb-1 block font-medium text-slate-700">Duration (minutes, optional)</span>
        <input
          className={FIELD}
          inputMode="numeric"
          value={form.minutes}
          onChange={(e) => set('minutes')(e.target.value)}
        />
      </label>
      <label className="block text-sm">
        <span className="mb-1 block font-medium text-slate-700">Duration label (optional)</span>
        <input
          className={FIELD}
          maxLength={60}
          value={form.durationLabel}
          onChange={(e) => set('durationLabel')(e.target.value)}
        />
        <span className="mt-1 block text-xs text-slate-500">
          Your own words, like &quot;3 hours&quot; or &quot;Weekly&quot;. Leave blank to show the
          minutes.
        </span>
      </label>
    </div>
  )
}

export function SessionCardList({ initial }: { initial: SessionRow[] }) {
  const [rows, setRows] = useState(initial)
  const [adding, setAdding] = useState<FormState>(EMPTY)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editForm, setEditForm] = useState<FormState>(EMPTY)
  const [pending, setPending] = useState(false)
  const [addError, setAddError] = useState<string | null>(null)
  const [rowError, setRowError] = useState<{ id: string; message: string } | null>(null)

  async function errorOf(res: Response, fallback: string): Promise<string> {
    const body = await res.json().catch(() => ({}))
    return typeof body?.error === 'string' ? body.error : fallback
  }

  async function create() {
    setAddError(null)
    const built = toBody({ ...adding })
    if ('error' in built) {
      setAddError(built.error)
      return
    }
    setPending(true)
    try {
      const res = await fetch('/api/coach/sessions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...built.body, sortOrder: rows.length }),
      })
      if (!res.ok) {
        setAddError(await errorOf(res, 'Could not add the session.'))
        return
      }
      const { service } = await res.json()
      setRows((r) => [...r, service])
      setAdding(EMPTY)
    } catch {
      setAddError('Could not add the session. Please check your connection.')
    } finally {
      setPending(false)
    }
  }

  async function saveEdit(row: SessionRow) {
    setRowError(null)
    const built = toBody(editForm)
    if ('error' in built) {
      setRowError({ id: row.id, message: built.error })
      return
    }
    // A pricing model this form cannot express is left untouched.
    const body = { ...built.body }
    if (!PRICING_MODELS.some((m) => m.value === editForm.pricingModel)) delete body.pricingModel
    setPending(true)
    try {
      const res = await fetch(`/api/coach/sessions/${row.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!res.ok) {
        setRowError({ id: row.id, message: await errorOf(res, 'Could not save the session.') })
        return
      }
      const { service } = await res.json()
      setRows((r) => r.map((x) => (x.id === row.id ? service : x)))
      setEditingId(null)
    } catch {
      setRowError({ id: row.id, message: 'Could not save. Please check your connection.' })
    } finally {
      setPending(false)
    }
  }

  async function remove(row: SessionRow) {
    if (!confirm(`Delete "${row.title}"? This cannot be undone.`)) return
    setRowError(null)
    setPending(true)
    try {
      const res = await fetch(`/api/coach/sessions/${row.id}`, { method: 'DELETE' })
      if (!res.ok) {
        // e.g. the 409 for a session that already has bookings.
        setRowError({ id: row.id, message: await errorOf(res, 'Could not delete the session.') })
        return
      }
      setRows((r) => r.filter((x) => x.id !== row.id))
    } catch {
      setRowError({ id: row.id, message: 'Could not delete. Please check your connection.' })
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="space-y-6">
      {rows.length === 0 ? (
        <p className="text-sm text-slate-500">
          You have no session cards yet. Add one below and it will appear on your storefront.
        </p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {rows.map((row) => (
            <li key={row.id} className="py-3">
              {editingId === row.id ? (
                <div className="space-y-3">
                  <SessionForm
                    form={editForm}
                    setForm={setEditForm}
                    existingModel={row.pricingModel}
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => saveEdit(row)}
                      className="rounded-xl bg-plum-600 px-4 py-2 text-sm font-semibold text-white hover:bg-plum-700 disabled:opacity-50"
                    >
                      Save session
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(null)
                        setRowError(null)
                      }}
                      className="rounded-xl border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-slate-900">{row.title}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {describe(row)} &middot; {formatPriceCents(row.priceCents, row.currency)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(row.id)
                        setEditForm(fromRow(row))
                        setRowError(null)
                      }}
                      className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-plum-600"
                      aria-label={`Edit ${row.title}`}
                      title="Edit"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => remove(row)}
                      className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-rose-600 disabled:opacity-40"
                      aria-label={`Delete ${row.title}`}
                      title="Delete"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              )}
              {rowError?.id === row.id && (
                <p role="alert" className="mt-2 text-sm text-rose-700">
                  {rowError.message}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="rounded-xl border border-slate-200 p-4">
        <h3 className="mb-3 text-sm font-semibold text-slate-900">Add a session</h3>
        <SessionForm form={adding} setForm={setAdding} />
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={pending}
            onClick={create}
            className="rounded-xl bg-plum-600 px-4 py-2 text-sm font-semibold text-white hover:bg-plum-700 disabled:opacity-50"
          >
            Add session
          </button>
          {addError && (
            <p role="alert" className="text-sm text-rose-700">
              {addError}
            </p>
          )}
        </div>
      </div>
    </div>
  )
}

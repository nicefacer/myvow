'use client'

import { useEffect, useState } from 'react'

/**
 * Admin editor for boost prices (spec 6.4): one row per (content type,
 * placement), reading the real BoostPricing table and saving each row through
 * POST /api/admin/boost-pricing. Replaces a mockup whose prices were hardcoded
 * and whose Save button had no handler.
 *
 * A pair with no saved row is shown as "Not offered"; members cannot buy it.
 * Saving changes only boosts bought afterwards -- each purchase freezes its
 * own price and days.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

type Row = { entityType: string; placement: string; priceCents: number; durationDays: number; isActive: boolean }
type Draft = { price: string; days: string; isActive: boolean }

export function BoostPricingEditor({
  types,
  placements,
}: {
  types: { value: string; label: string }[]
  placements: { value: string; label: string }[]
}) {
  const [rows, setRows] = useState<Map<string, Row> | null>(null)
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [saving, setSaving] = useState<string | null>(null)
  const [messages, setMessages] = useState<Record<string, { ok: boolean; text: string }>>({})
  const [loadError, setLoadError] = useState<string | null>(null)

  const key = (t: string, p: string) => `${t}:${p}`

  useEffect(() => {
    fetch('/api/admin/boost-pricing')
      .then(async (res) => {
        const data = await res.json().catch(() => null)
        if (!res.ok) throw new Error(data?.error ?? 'Could not load boost prices.')
        const map = new Map<string, Row>()
        for (const r of (data?.pricing ?? []) as Row[]) map.set(key(r.entityType, r.placement), r)
        setRows(map)
      })
      .catch((err: Error) => {
        setLoadError(err.message)
        setRows(new Map())
      })
  }, [])

  function draftFor(k: string): Draft {
    if (drafts[k]) return drafts[k]
    const row = rows?.get(k)
    return row
      ? { price: (row.priceCents / 100).toFixed(2), days: String(row.durationDays), isActive: row.isActive }
      : { price: '', days: '', isActive: true }
  }

  function setDraft(k: string, patch: Partial<Draft>) {
    setDrafts((d) => ({ ...d, [k]: { ...draftFor(k), ...patch } }))
  }

  async function save(entityType: string, placement: string) {
    const k = key(entityType, placement)
    const d = draftFor(k)
    const priceOk = /^\d{1,5}(\.\d{1,2})?$/.test(d.price.trim())
    const days = Number.parseInt(d.days, 10)
    if (!priceOk || Number(d.price) <= 0 || !Number.isInteger(days) || days < 1 || days > 365) {
      setMessages((m) => ({ ...m, [k]: { ok: false, text: 'Enter a price above 0 (like 25 or 25.00) and 1 to 365 days.' } }))
      return
    }
    setSaving(k)
    try {
      const res = await fetch('/api/admin/boost-pricing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entityType,
          placement,
          priceCents: Math.round(Number(d.price) * 100),
          durationDays: days,
          isActive: d.isActive,
        }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        setMessages((m) => ({ ...m, [k]: { ok: false, text: data?.error ?? 'Not saved.' } }))
        return
      }
      setRows((prev) => new Map(prev ?? []).set(k, data.pricing as Row))
      setDrafts((prev) => {
        const next = { ...prev }
        delete next[k]
        return next
      })
      setMessages((m) => ({ ...m, [k]: { ok: true, text: 'Saved.' } }))
    } catch {
      setMessages((m) => ({ ...m, [k]: { ok: false, text: 'Not saved. Check your connection.' } }))
    } finally {
      setSaving(null)
    }
  }

  if (rows === null) return <p className="text-sm text-slate-500">Loading prices...</p>

  return (
    <div className="space-y-8">
      {loadError && (
        <p role="alert" className="text-sm text-red-700">
          {loadError}
        </p>
      )}
      {types.map((type) => (
        <section key={type.value} className="rounded-xl border border-slate-200 bg-white">
          <h2 className="border-b border-slate-100 bg-slate-50/60 px-4 py-3 font-semibold text-slate-900">{type.label}</h2>
          <div className="divide-y divide-slate-100">
            {placements.map((placement) => {
              const k = key(type.value, placement.value)
              const d = draftFor(k)
              const saved = rows.get(k)
              const msg = messages[k]
              return (
                <div key={k} className="grid gap-3 px-4 py-3 md:grid-cols-[1fr_8rem_7rem_7rem_auto] md:items-end">
                  <div>
                    <p className="text-sm font-medium text-slate-800">{placement.label}</p>
                    <p className="text-xs text-slate-500">
                      {saved ? (saved.isActive ? 'On sale' : 'Saved, switched off') : 'Not offered'}
                    </p>
                  </div>
                  <label className="text-xs text-slate-500">
                    Price (USD)
                    <input
                      value={d.price}
                      onChange={(e) => setDraft(k, { price: e.target.value })}
                      inputMode="decimal"
                      placeholder="25.00"
                      className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-sm text-slate-900"
                    />
                  </label>
                  <label className="text-xs text-slate-500">
                    Days
                    <input
                      value={d.days}
                      onChange={(e) => setDraft(k, { days: e.target.value })}
                      inputMode="numeric"
                      placeholder="7"
                      className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-sm text-slate-900"
                    />
                  </label>
                  <label className="flex items-center gap-2 text-sm text-slate-700">
                    <input type="checkbox" checked={d.isActive} onChange={(e) => setDraft(k, { isActive: e.target.checked })} />
                    On sale
                  </label>
                  <div className="space-y-1">
                    <button
                      type="button"
                      onClick={() => save(type.value, placement.value)}
                      disabled={saving !== null}
                      className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
                    >
                      {saving === k ? 'Saving' : 'Save'}
                    </button>
                    {msg && (
                      <p role={msg.ok ? 'status' : 'alert'} className={`text-xs ${msg.ok ? 'text-emerald-700' : 'text-red-700'}`}>
                        {msg.text}
                      </p>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      ))}
    </div>
  )
}

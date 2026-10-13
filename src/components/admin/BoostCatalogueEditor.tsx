'use client'

/**
 * The admin boost catalogue editor.
 *
 * Replaces a mockup. The page it supersedes had `defaultValue` number inputs
 * and a Save button with no onClick, so an admin could type a price, press
 * Save, see nothing happen, and reasonably conclude the price had been set.
 *
 * Prices are held and sent as decimal STRINGS. Parsing to a float on the way
 * in and back out is where cents go missing.
 */

import { useCallback, useEffect, useState } from 'react'
import { AlertCircle, Check, Loader2, Save, Zap } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'

const API = '/api/admin/boost-pricing'

interface Entry {
  entityType: string
  label: string
  placement: string
  description: string | null
  price: string | null
  durationDays: number | null
  isActive: boolean
  sortOrder: number
  configured: boolean
  suggestedPrice: number
  suggestedDurationDays: number
}

interface Deferred {
  key: string
  label: string
  why: string
}

const FIELD =
  'rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-rose-400'

export function BoostCatalogueEditor({ deferred }: { deferred: readonly Deferred[] }) {
  const [entries, setEntries] = useState<Entry[]>([])
  const [orphans, setOrphans] = useState<{ entityType: string; price: string }[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch(API)
      if (!res.ok) throw new Error('Could not load the catalogue.')
      const data = await res.json()
      setEntries(data.catalogue ?? [])
      setOrphans(data.orphans ?? [])
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the catalogue.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  function edit(entityType: string, patch: Partial<Entry>) {
    setEntries((prev) =>
      prev.map((entry) => (entry.entityType === entityType ? { ...entry, ...patch } : entry))
    )
    // A stale "Saved" tick next to a field being edited claims something that
    // is no longer true.
    setSaved((current) => (current === entityType ? null : current))
  }

  async function save(entry: Entry) {
    setSaving(entry.entityType)
    setError(null)
    try {
      const res = await fetch(API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entityType: entry.entityType,
          // An unconfigured row shows the suggested values as placeholders, so
          // saving one without typing anything should store the suggestion
          // rather than fail validation on an empty string.
          price: entry.price ?? String(entry.suggestedPrice),
          durationDays: entry.durationDays ?? entry.suggestedDurationDays,
          label: entry.label,
          description: entry.description,
          isActive: entry.isActive,
          sortOrder: entry.sortOrder,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error ?? 'Could not save.')
      edit(entry.entityType, { configured: true })
      setSaved(entry.entityType)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.')
    } finally {
      setSaving(null)
    }
  }

  if (loading) {
    return (
      <p className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading the catalogue
      </p>
    )
  }

  return (
    <div className="space-y-6">
      {error && (
        <p className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle className="h-4 w-4 shrink-0" /> {error}
        </p>
      )}

      <Card>
        <CardHeader className="border-b bg-slate-50/50">
          <CardTitle className="flex items-center gap-2 text-lg">
            <Zap className="h-5 w-5 fill-rose-400 text-rose-400" />
            What people pay to boost
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-6">
          <p className="mb-6 max-w-3xl text-sm text-slate-500">
            These prices are what coaches and members see on their settings page. A type that is
            turned off disappears from their list without losing its price or its sales history.
            Boosting changes where something appears; it never puts an unapproved listing in front
            of anyone, which stays the job of the approval queue.
          </p>

          <div className="space-y-4">
            {entries.map((entry) => (
              <div
                key={entry.entityType}
                className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm lg:flex-row lg:items-start"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      className="min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-1 py-0.5 font-bold text-slate-900 hover:border-slate-200 focus:border-slate-300 focus:outline-none"
                      value={entry.label}
                      aria-label={`${entry.entityType} label`}
                      onChange={(e) => edit(entry.entityType, { label: e.target.value })}
                    />
                    {!entry.configured && (
                      <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-700">
                        Not priced yet
                      </Badge>
                    )}
                    {entry.configured && !entry.isActive && (
                      <Badge variant="outline" className="border-slate-200 bg-slate-100 text-slate-600">
                        Off
                      </Badge>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-500">{entry.placement}</p>
                  <input
                    className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm text-slate-600 outline-none focus:ring-2 focus:ring-rose-400"
                    placeholder="One line the buyer sees next to the price (optional)"
                    value={entry.description ?? ''}
                    aria-label={`${entry.label} description`}
                    onChange={(e) => edit(entry.entityType, { description: e.target.value })}
                  />
                </div>

                <div className="flex flex-wrap items-end gap-4">
                  <label className="space-y-1">
                    <span className="block text-xs font-semibold text-slate-500">Days</span>
                    <input
                      type="number"
                      min={1}
                      max={365}
                      className={`w-20 ${FIELD}`}
                      value={entry.durationDays ?? ''}
                      placeholder={String(entry.suggestedDurationDays)}
                      onChange={(e) =>
                        edit(entry.entityType, {
                          durationDays: e.target.value === '' ? null : Number(e.target.value),
                        })
                      }
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="block text-xs font-semibold text-slate-500">Price</span>
                    <div className="relative">
                      <span className="absolute left-3 top-2 text-slate-500">$</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        className={`w-28 pl-7 ${FIELD}`}
                        value={entry.price ?? ''}
                        placeholder={String(entry.suggestedPrice)}
                        onChange={(e) =>
                          edit(entry.entityType, {
                            price: e.target.value === '' ? null : e.target.value,
                          })
                        }
                      />
                    </div>
                  </label>

                  <label className="flex cursor-pointer items-center gap-2 pb-2">
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded border-slate-300"
                      checked={entry.isActive}
                      onChange={(e) => edit(entry.entityType, { isActive: e.target.checked })}
                    />
                    <span className="text-xs font-semibold text-slate-600">On sale</span>
                  </label>

                  <button
                    type="button"
                    onClick={() => void save(entry)}
                    disabled={saving === entry.entityType}
                    className="mb-0.5 inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
                  >
                    {saving === entry.entityType ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : saved === entry.entityType ? (
                      <Check className="h-4 w-4" />
                    ) : (
                      <Save className="h-4 w-4" />
                    )}
                    {saved === entry.entityType ? 'Saved' : 'Save'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {orphans.length > 0 && (
        <Card>
          <CardHeader className="border-b bg-amber-50/60">
            <CardTitle className="text-base text-amber-900">Priced, but unsupported</CardTitle>
          </CardHeader>
          <CardContent className="pt-5">
            <p className="mb-3 text-sm text-slate-600">
              These rows have a price but no code behind them any more, so buying one would take
              money and do nothing. Shown rather than hidden, because an admin cannot withdraw a
              row they cannot see.
            </p>
            <ul className="space-y-1 text-sm text-slate-700">
              {orphans.map((orphan) => (
                <li key={orphan.entityType}>
                  <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">
                    {orphan.entityType}
                  </code>{' '}
                  at ${orphan.price}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {deferred.length > 0 && (
        <Card>
          <CardHeader className="border-b bg-slate-50/50">
            <CardTitle className="text-base">Not available yet</CardTitle>
          </CardHeader>
          <CardContent className="pt-5">
            <ul className="space-y-3">
              {deferred.map((item) => (
                <li key={item.key}>
                  <p className="text-sm font-semibold text-slate-900">{item.label}</p>
                  <p className="text-xs text-slate-500">{item.why}</p>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  )
}

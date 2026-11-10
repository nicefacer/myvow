'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loader2, Megaphone } from 'lucide-react'
import { formatCents } from '@/lib/listings/input'
import { MINE_TYPE_LABEL, isBoostLive, type BoostableRow, type MineType } from '@/lib/boost/mine'

/**
 * Boosting, from any role's Settings page.
 *
 * The brief: "boasting will be activated in all users dashboard from their
 * settings page". This lives in the shared AccountSettings, so one component
 * reaches the client, staff, ambassador and coach dashboards rather than each
 * growing its own.
 *
 * It offers the member their OWN content only -- the picker is filled from
 * /api/boost/mine, every query of which is scoped to the caller. That is for
 * usability; the boundary is enforced again in api/boost/payment, which checks
 * ownership itself and would refuse an id typed by hand.
 *
 * Programmes are absent: a Program is an NGO programme with a budget and
 * beneficiaries, with no member owner, so it is never a member's to boost.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

interface PlacementOption {
  placement: string
  label: string
  priceCents: number
  durationDays: number
}

function liveUntilLabel(iso: string | null): string | null {
  if (!isBoostLive(iso)) return null
  return new Date(iso as string).toLocaleDateString()
}

export function BoostStore() {
  const [rows, setRows] = useState<BoostableRow[]>([])
  const [availableCents, setAvailableCents] = useState(0)
  const [loading, setLoading] = useState(true)
  const [picked, setPicked] = useState<BoostableRow | null>(null)
  const [options, setOptions] = useState<PlacementOption[] | null>(null)
  const [optionsFor, setOptionsFor] = useState<MineType | null>(null)
  const [buying, setBuying] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/boost/mine')
      if (!res.ok) {
        setRows([])
        return
      }
      const data = await res.json()
      setRows(Array.isArray(data.rows) ? data.rows : [])
      setAvailableCents(typeof data.availableCents === 'number' ? data.availableCents : 0)
    } catch {
      setRows([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  // Prices are per content type, so they are fetched when the type changes
  // rather than once per row.
  async function pick(row: BoostableRow) {
    setPicked(row)
    setError(null)
    setDone(null)
    if (optionsFor === row.entityType && options) return
    setOptions(null)
    try {
      const res = await fetch(`/api/boost/pricing?entityType=${row.entityType}`)
      const data = await res.json().catch(() => null)
      setOptions(res.ok && Array.isArray(data?.options) ? data.options : [])
      setOptionsFor(row.entityType)
    } catch {
      setOptions([])
      setOptionsFor(row.entityType)
    }
  }

  async function buy(row: BoostableRow, option: PlacementOption) {
    setBuying(option.placement)
    setError(null)
    setDone(null)
    try {
      const res = await fetch('/api/boost/payment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entityType: row.entityType,
          entityId: row.entityId,
          placement: option.placement,
          paymentMethod: 'WALLET',
        }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        setError(data?.error ?? 'The boost could not be started. Please try again.')
        return
      }
      setDone(`"${row.title}" is boosted for ${option.durationDays} days.`)
      setPicked(null)
      await load()
    } catch {
      setError('The boost could not be started. Please check your connection.')
    } finally {
      setBuying(null)
    }
  }

  const hasContent = rows.length > 0

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-7">
      <h2 className="mb-1 flex items-center gap-2 text-lg font-semibold text-mv-plum">
        <Megaphone className="h-5 w-5 text-mv-rose-ink" />
        Boosting
      </h2>
      <p className="mb-5 text-sm text-slate-500">
        A boost is a paid placement that moves one of your listings up its directory for a set number of days. It is
        paid from your MyVow wallet, and the price is set by MyVow per content type and placement. Nothing is charged
        until you choose a placement below.
      </p>

      <p className="mb-5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm">
        <span className="text-slate-500">Wallet available: </span>
        <span className="font-semibold text-plum-950">{formatCents(availableCents, 'USD')}</span>
      </p>

      {done && (
        <p role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {done}
        </p>
      )}
      {error && (
        <p role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </p>
      )}

      {loading ? (
        <div className="flex justify-center py-8">
          <Loader2 className="h-6 w-6 animate-spin text-plum-400" />
        </div>
      ) : !hasContent ? (
        <p className="py-4 text-center text-sm text-slate-500">
          You have nothing to boost yet. Publish an event, a product or a post and it will appear here.
        </p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {rows.map((row) => {
            const until = liveUntilLabel(row.boostedUntil)
            const isPicked = picked?.entityId === row.entityId && picked?.entityType === row.entityType
            return (
              <li key={`${row.entityType}:${row.entityId}`} className="py-3.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900">{row.title}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {MINE_TYPE_LABEL[row.entityType]}
                      {until ? ` -- boosted until ${until}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => (isPicked ? setPicked(null) : pick(row))}
                    className="min-h-[44px] rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-mv-plum transition hover:bg-mv-mist"
                  >
                    {isPicked ? 'Cancel' : until ? 'Extend' : 'Boost'}
                  </button>
                </div>

                {isPicked && (
                  <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                    {options === null ? (
                      <div className="flex justify-center py-2">
                        <Loader2 className="h-4 w-4 animate-spin text-plum-400" />
                      </div>
                    ) : options.length === 0 ? (
                      <p className="text-sm text-slate-500">
                        No placements are priced for {MINE_TYPE_LABEL[row.entityType].toLowerCase()} yet.
                      </p>
                    ) : (
                      <ul className="space-y-2">
                        {options.map((option) => (
                          <li key={option.placement} className="flex flex-wrap items-center justify-between gap-3">
                            <span className="text-sm text-slate-700">
                              {option.label} -- {formatCents(option.priceCents, 'USD')} for {option.durationDays} days
                            </span>
                            <button
                              type="button"
                              disabled={buying !== null}
                              onClick={() => buy(row, option)}
                              className="min-h-[44px] rounded-xl bg-plum-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-plum-700 disabled:opacity-60"
                            >
                              {buying === option.placement ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                'Pay from wallet'
                              )}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

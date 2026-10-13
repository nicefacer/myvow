'use client'

/**
 * Boosts that were bought: what is running now, what has expired, and what it
 * earned.
 *
 * Buyers appear by public display name, the same rule the bookings log
 * follows. Nothing here opens a sealed record.
 */

import { useCallback, useEffect, useState } from 'react'
import { AlertCircle, Loader2, Wallet, Zap } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'

const API = '/api/admin/boost-purchases'

const STATUSES = ['ACTIVE', 'EXPIRED', 'REFUNDED'] as const

const STATUS_STYLE: Record<string, string> = {
  ACTIVE: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  EXPIRED: 'bg-slate-100 text-slate-600 border-slate-200',
  REFUNDED: 'bg-amber-50 text-amber-700 border-amber-200',
}

interface Row {
  id: string
  entityType: string
  entityId: string
  entityTitle: string | null
  pricePaid: string
  currency: string
  durationDays: number
  paymentMethod: string
  startsAt: string
  endsAt: string
  status: string
  createdAt: string
  buyerDisplayName: string
}

interface Payload {
  rows: Row[]
  total: number
  page: number
  totalPages: number
  totals: { revenue: string; activeNow: number }
}

function day(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '--' : date.toLocaleDateString()
}

export function BoostPurchaseList() {
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const [data, setData] = useState<Payload | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async (activeStatus: string, pageNumber: number) => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (activeStatus) params.set('status', activeStatus)
      params.set('page', String(pageNumber))
      const res = await fetch(`${API}?${params.toString()}`)
      if (!res.ok) throw new Error('Could not load boost sales.')
      setData((await res.json()) as Payload)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load boost sales.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load(status, page)
  }, [load, status, page])

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardContent className="flex items-center gap-4 py-5">
            <div className="rounded-xl bg-emerald-50 p-2.5">
              <Zap className="h-5 w-5 text-emerald-600" />
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Running now
              </p>
              <p className="text-2xl font-bold text-slate-900">
                {data ? data.totals.activeNow.toLocaleString() : '--'}
              </p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center gap-4 py-5">
            <div className="rounded-xl bg-slate-100 p-2.5">
              <Wallet className="h-5 w-5 text-slate-600" />
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Boost revenue
              </p>
              <p className="text-2xl font-bold text-slate-900">
                {data ? `$${data.totals.revenue}` : '--'}
              </p>
              <p className="text-[11px] text-slate-400">Refunds excluded.</p>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex-row items-center justify-between gap-4 border-b bg-slate-50/50">
          <CardTitle className="text-base">
            Boost sales{data ? ` (${data.total.toLocaleString()})` : ''}
          </CardTitle>
          <select
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm"
            value={status}
            aria-label="Filter boost sales by status"
            onChange={(e) => {
              setPage(1)
              setStatus(e.target.value)
            }}
          >
            <option value="">All statuses</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </CardHeader>
        <CardContent className="pt-6">
          {error ? (
            <p className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              <AlertCircle className="h-4 w-4 shrink-0" /> {error}
            </p>
          ) : loading && !data ? (
            <p className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading
            </p>
          ) : !data || data.rows.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500">
              No boosts have been bought yet.
            </p>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                      <th className="px-3 py-2.5 font-semibold">What</th>
                      <th className="px-3 py-2.5 font-semibold">Type</th>
                      <th className="px-3 py-2.5 font-semibold">Buyer</th>
                      <th className="px-3 py-2.5 font-semibold">Paid</th>
                      <th className="px-3 py-2.5 font-semibold">Runs</th>
                      <th className="px-3 py-2.5 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.rows.map((row) => (
                      <tr key={row.id} className="hover:bg-slate-50">
                        <td className="max-w-xs truncate px-3 py-3 font-medium text-slate-900">
                          {/*
                            The title is captured at purchase, so a receipt
                            still reads correctly after the entity is renamed
                            or deleted. Falling back to the id means a row is
                            always traceable even when it was never captured.
                          */}
                          {row.entityTitle || <code className="text-xs">{row.entityId}</code>}
                        </td>
                        <td className="px-3 py-3 text-slate-600">
                          <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">
                            {row.entityType}
                          </code>
                        </td>
                        <td className="px-3 py-3 text-slate-700">{row.buyerDisplayName}</td>
                        <td className="px-3 py-3 whitespace-nowrap text-slate-700">
                          {row.currency} {row.pricePaid}
                          <span className="block text-xs text-slate-400">
                            {row.paymentMethod === 'CARD' ? 'card (simulated)' : 'wallet'}
                          </span>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap text-slate-600">
                          {day(row.startsAt)} to {day(row.endsAt)}
                          <span className="block text-xs text-slate-400">
                            {row.durationDays} days
                          </span>
                        </td>
                        <td className="px-3 py-3">
                          <Badge variant="outline" className={STATUS_STYLE[row.status] ?? ''}>
                            {row.status}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mt-5 flex items-center justify-between gap-4">
                <p className="text-xs text-slate-500">
                  Page {data.page} of {data.totalPages}
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={data.page <= 1 || loading}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-medium text-slate-700 disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={data.page >= data.totalPages || loading}
                    onClick={() => setPage((p) => p + 1)}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-medium text-slate-700 disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

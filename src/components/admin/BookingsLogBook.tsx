'use client'

/**
 * The admin bookings log book.
 *
 * Rows plus the aggregate panels. Two presentation rules carry the privacy
 * posture from the server all the way to the screen:
 *
 * 1. A withheld bucket renders as "withheld", never as a blank or a zero. A
 *    missing row reads as "none", which is a different and wrong answer, and
 *    the suppression module goes to some trouble to keep the key precisely so
 *    this component can say so.
 * 2. A withheld rate renders as "--" with the reason. A rate shown as 0%
 *    because its inputs were suppressed is a fabricated number.
 */

import { useCallback, useEffect, useState } from 'react'
import { AlertCircle, CalendarCheck, Clock, Loader2, Search, ShieldCheck, X } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'

const API = '/api/admin/bookings'

const STATUSES = ['PENDING', 'CONFIRMED', 'DECLINED', 'WITHDRAWN'] as const
type Status = (typeof STATUSES)[number]

const STATUS_STYLE: Record<string, string> = {
  PENDING: 'bg-amber-50 text-amber-700 border-amber-200',
  CONFIRMED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  DECLINED: 'bg-red-50 text-red-700 border-red-200',
  WITHDRAWN: 'bg-slate-100 text-slate-600 border-slate-200',
}

interface Row {
  id: string
  status: Status
  startAt: string
  endAt: string
  createdAt: string
  serviceTitle: string
  coachDisplayName: string
  clientDisplayName: string
  clientTimezone: string
  appointmentId: string | null
  hasNote: boolean
}

interface Bucket {
  key: string
  count: number | null
  suppressed: boolean
}

interface Panel {
  query: string
  description: string
  dimension: string
  buckets: Bucket[]
  suppression: { total: number; withheld: number }
}

interface Rates {
  confirmation: number | null
  decline: number | null
  withdrawal: number | null
  completion: number | null
}

interface Payload {
  rows: Row[]
  total: number
  page: number
  pageSize: number
  totalPages: number
  totals: { requests: number; pending: number; appointments: number; completed: number }
  panels: Panel[]
  rates: Rates | null
}

interface Filters {
  status: string
  coach: string
  service: string
  from: string
  to: string
}

const EMPTY_FILTERS: Filters = { status: '', coach: '', service: '', from: '', to: '' }

const FIELD =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-rose-400'

function when(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '--'
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/** A rate, or an honest dash. Never a zero standing in for "withheld". */
function pct(value: number | null): string {
  return value === null ? '--' : `${Math.round(value * 100)}%`
}

export function BookingsLogBook() {
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS)
  const [applied, setApplied] = useState<Filters>(EMPTY_FILTERS)
  const [page, setPage] = useState(1)
  const [data, setData] = useState<Payload | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async (active: Filters, pageNumber: number) => {
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams()
      for (const [key, value] of Object.entries(active)) {
        if (value) params.set(key, value)
      }
      params.set('page', String(pageNumber))
      const res = await fetch(`${API}?${params.toString()}`)
      if (!res.ok) throw new Error(res.status === 403 ? 'You do not have access to this.' : 'Could not load bookings.')
      setData((await res.json()) as Payload)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load bookings.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load(applied, page)
  }, [load, applied, page])

  function apply() {
    setPage(1)
    setApplied(filters)
  }

  function clear() {
    setFilters(EMPTY_FILTERS)
    setPage(1)
    setApplied(EMPTY_FILTERS)
  }

  const hasFilters = Object.values(applied).some(Boolean)

  return (
    <div className="space-y-6">
      {/* Summary strip ------------------------------------------------- */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat icon={CalendarCheck} label="Booking requests" value={data?.totals.requests} />
        <Stat icon={Clock} label="Awaiting a coach" value={data?.totals.pending} />
        <Stat icon={CalendarCheck} label="Appointments" value={data?.totals.appointments} />
        <Stat icon={ShieldCheck} label="Completed" value={data?.totals.completed} />
      </div>

      {/* Rates --------------------------------------------------------- */}
      <Card>
        <CardHeader className="border-b bg-slate-50/50">
          <CardTitle className="text-base">Outcome rates</CardTitle>
        </CardHeader>
        <CardContent className="pt-6">
          <div className="grid gap-4 sm:grid-cols-4">
            <Rate label="Confirmed" value={data?.rates?.confirmation ?? null} />
            <Rate label="Declined" value={data?.rates?.decline ?? null} />
            <Rate label="Withdrawn" value={data?.rates?.withdrawal ?? null} />
            <Rate label="Completed" value={data?.rates?.completion ?? null} />
          </div>
          <p className="mt-4 text-xs text-slate-500">
            A rate reads &ldquo;--&rdquo; when the numbers behind it were withheld for being too
            small to report. It is never shown as zero: a fabricated number is worse than a
            missing one.
          </p>
        </CardContent>
      </Card>

      {/* Filters ------------------------------------------------------- */}
      <Card>
        <CardHeader className="border-b bg-slate-50/50">
          <CardTitle className="text-base">Filter the log</CardTitle>
        </CardHeader>
        <CardContent className="pt-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-500">Status</span>
              <select
                className={FIELD}
                value={filters.status}
                onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}
              >
                <option value="">Any</option>
                {STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {status}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-500">Coach</span>
              <input
                className={FIELD}
                value={filters.coach}
                placeholder="Display name"
                onChange={(e) => setFilters((f) => ({ ...f, coach: e.target.value }))}
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-500">Service</span>
              <input
                className={FIELD}
                value={filters.service}
                placeholder="Service title"
                onChange={(e) => setFilters((f) => ({ ...f, service: e.target.value }))}
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-500">Sessions from</span>
              <input
                type="date"
                className={FIELD}
                value={filters.from}
                onChange={(e) => setFilters((f) => ({ ...f, from: e.target.value }))}
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-500">Sessions before</span>
              <input
                type="date"
                className={FIELD}
                value={filters.to}
                onChange={(e) => setFilters((f) => ({ ...f, to: e.target.value }))}
              />
            </label>
          </div>
          <div className="mt-5 flex items-center gap-3">
            <button
              type="button"
              onClick={apply}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-800"
            >
              <Search className="h-4 w-4" /> Apply
            </button>
            {hasFilters && (
              <button
                type="button"
                onClick={clear}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
              >
                <X className="h-4 w-4" /> Clear
              </button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* The log ------------------------------------------------------- */}
      <Card>
        <CardHeader className="border-b bg-slate-50/50">
          <CardTitle className="text-base">
            The log{data ? ` (${data.total.toLocaleString()})` : ''}
          </CardTitle>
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
              {hasFilters ? 'No bookings match these filters.' : 'No bookings yet.'}
            </p>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                      <th className="px-3 py-2.5 font-semibold">Session</th>
                      <th className="px-3 py-2.5 font-semibold">Coach</th>
                      <th className="px-3 py-2.5 font-semibold">Client</th>
                      <th className="px-3 py-2.5 font-semibold">Service</th>
                      <th className="px-3 py-2.5 font-semibold">Status</th>
                      <th className="px-3 py-2.5 font-semibold">Requested</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.rows.map((row) => (
                      <tr key={row.id} className="hover:bg-slate-50">
                        <td className="px-3 py-3 whitespace-nowrap">
                          <span className="font-medium text-slate-900">{when(row.startAt)}</span>
                          <span className="block text-xs text-slate-500">{row.clientTimezone}</span>
                        </td>
                        <td className="px-3 py-3 text-slate-700">{row.coachDisplayName}</td>
                        <td className="px-3 py-3 text-slate-700">{row.clientDisplayName}</td>
                        <td className="px-3 py-3 text-slate-700">
                          {row.serviceTitle}
                          {row.hasNote && (
                            <span
                              className="ml-2 text-xs text-slate-400"
                              title="The client left a note. Its contents are the coach's to read, not an admin's."
                            >
                              (note)
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3">
                          <Badge variant="outline" className={STATUS_STYLE[row.status] ?? ''}>
                            {row.status}
                          </Badge>
                          {row.status === 'CONFIRMED' && !row.appointmentId && (
                            <span
                              className="ml-2 text-xs text-amber-600"
                              title="Confirmed but no appointment is linked. Worth a look."
                            >
                              !
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap text-slate-500">
                          {when(row.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mt-5 flex items-center justify-between gap-4">
                <p className="text-xs text-slate-500">
                  Page {data.page} of {data.totalPages}. Names shown are public display names;
                  nothing here opens a sealed record.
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

      {/* Panels -------------------------------------------------------- */}
      {data?.panels?.length ? (
        <div className="grid gap-6 lg:grid-cols-2">
          {data.panels.map((panel) => (
            <PanelCard key={panel.query} panel={panel} />
          ))}
        </div>
      ) : null}
    </div>
  )
}

function Stat({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof CalendarCheck
  label: string
  value: number | undefined
}) {
  return (
    <Card>
      <CardContent className="flex items-center gap-4 py-5">
        <div className="rounded-xl bg-slate-100 p-2.5">
          <Icon className="h-5 w-5 text-slate-600" />
        </div>
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
          <p className="text-2xl font-bold text-slate-900">
            {value === undefined ? '--' : value.toLocaleString()}
          </p>
        </div>
      </CardContent>
    </Card>
  )
}

function Rate({ label, value }: { label: string; value: number | null }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3.5">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-bold text-slate-900">{pct(value)}</p>
      {value === null && <p className="mt-0.5 text-[11px] text-slate-400">withheld</p>}
    </div>
  )
}

function PanelCard({ panel }: { panel: Panel }) {
  const visible = panel.buckets.filter((b) => !b.suppressed && b.count !== null)
  const max = visible.reduce((acc, b) => Math.max(acc, b.count ?? 0), 0)

  return (
    <Card>
      <CardHeader className="border-b bg-slate-50/50">
        <CardTitle className="text-sm">{panel.dimension}</CardTitle>
      </CardHeader>
      <CardContent className="pt-5">
        <p className="mb-4 text-xs text-slate-500">{panel.description}</p>
        {panel.buckets.length === 0 ? (
          <p className="py-4 text-center text-sm text-slate-500">No data yet.</p>
        ) : (
          <ul className="space-y-2">
            {panel.buckets.map((bucket) => (
              <li key={bucket.key} className="flex items-center gap-3">
                <span className="w-40 shrink-0 truncate text-xs text-slate-600" title={bucket.key}>
                  {bucket.key}
                </span>
                <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                  {!bucket.suppressed && bucket.count !== null && max > 0 && (
                    <span
                      className="block h-full rounded-full bg-rose-400"
                      style={{ width: `${Math.max(2, (bucket.count / max) * 100)}%` }}
                    />
                  )}
                </span>
                {/*
                  A withheld bucket says so. Rendering it blank, or as 0, turns
                  "we are not telling you" into "there were none" -- which is
                  the exact confusion the suppression module keeps the key to
                  avoid.
                */}
                <span
                  className={`w-24 shrink-0 text-right text-xs font-medium ${
                    bucket.suppressed ? 'text-slate-400' : 'text-slate-900'
                  }`}
                >
                  {bucket.suppressed ? 'withheld' : (bucket.count ?? 0).toLocaleString()}
                </span>
              </li>
            ))}
          </ul>
        )}
        {panel.suppression.withheld > 0 && (
          <p className="mt-4 text-[11px] text-slate-400">
            {panel.suppression.withheld} of {panel.suppression.total} withheld: a cohort small
            enough to identify somebody is not reported, and a second is withheld alongside it so
            the first cannot be recovered by subtraction.
          </p>
        )}
      </CardContent>
    </Card>
  )
}

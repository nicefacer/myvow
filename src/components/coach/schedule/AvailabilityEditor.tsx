'use client'

import { useEffect, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import {
  browserTimezone,
  formatDateTime,
  hhmmToMinutes,
  isValidTimezone,
  minutesToHHmm,
  parseZoned,
} from '@/lib/coach/schedule-tz'
import { apiError, type TimeOff, type Win } from './types'

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

type Row = { dayOfWeek: number; start: string; end: string }

const field = 'rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm'
const primary =
  'rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50'

/** Weekly availability windows (one timezone) plus one-off time off. */
export function AvailabilityEditor({ onChanged }: { onChanged?: () => void }) {
  const [rows, setRows] = useState<Row[]>([])
  const [tz, setTz] = useState(browserTimezone())
  const [timeOff, setTimeOff] = useState<TimeOff[]>([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)

  const [offStart, setOffStart] = useState('')
  const [offEnd, setOffEnd] = useState('')
  const [offReason, setOffReason] = useState('')
  const [offError, setOffError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    async function load() {
      try {
        const [a, t] = await Promise.all([
          fetch('/api/coach/schedule/availability'),
          fetch('/api/coach/schedule/time-off'),
        ])
        if (a.ok) {
          const j = await a.json()
          const w: Win[] = j.availability ?? []
          if (alive) {
            setRows(
              w.map((x) => ({
                dayOfWeek: x.dayOfWeek,
                start: minutesToHHmm(x.startMinutes),
                end: minutesToHHmm(x.endMinutes),
              }))
            )
            if (w[0]?.timezone) setTz(w[0].timezone)
          }
        }
        if (t.ok) {
          const j = await t.json()
          if (alive) setTimeOff(j.timeOff ?? [])
        }
      } catch {
        if (alive) setError('Could not load your availability.')
      } finally {
        if (alive) setLoaded(true)
      }
    }
    void load()
    return () => {
      alive = false
    }
  }, [])

  const update = (i: number, patch: Partial<Row>) => {
    setSaved(false)
    setRows((r) => r.map((x, idx) => (idx === i ? { ...x, ...patch } : x)))
  }

  async function save() {
    setError(null)
    setSaved(false)
    const zone = tz.trim()
    if (!isValidTimezone(zone)) {
      setError('Enter a valid timezone, e.g. America/Chicago.')
      return
    }
    const windows = []
    for (const r of rows) {
      const startMinutes = hhmmToMinutes(r.start)
      const endMinutes = hhmmToMinutes(r.end)
      if (!Number.isFinite(startMinutes) || !Number.isFinite(endMinutes) || startMinutes >= endMinutes) {
        setError('Each window must end after it starts.')
        return
      }
      windows.push({ dayOfWeek: r.dayOfWeek, startMinutes, endMinutes, timezone: zone })
    }
    setSaving(true)
    try {
      const res = await fetch('/api/coach/schedule/availability', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ windows }),
      })
      if (!res.ok) {
        setError(await apiError(res, 'Could not save availability.'))
        return
      }
      setSaved(true)
      onChanged?.()
    } catch {
      setError('Could not save availability.')
    } finally {
      setSaving(false)
    }
  }

  async function addOff() {
    setOffError(null)
    const zone = isValidTimezone(tz.trim()) ? tz.trim() : browserTimezone()
    const startAt = parseZoned(offStart, zone)
    const endAt = parseZoned(offEnd, zone)
    if (!startAt || !endAt) {
      setOffError('Choose a start and end for your time off.')
      return
    }
    if (endAt <= startAt) {
      setOffError('Time off must end after it starts.')
      return
    }
    try {
      const res = await fetch('/api/coach/schedule/time-off', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          startAt: startAt.toISOString(),
          endAt: endAt.toISOString(),
          reason: offReason.trim() || null,
        }),
      })
      if (!res.ok) {
        setOffError(await apiError(res, 'Could not add time off.'))
        return
      }
      const j = await res.json()
      if (j.timeOff) setTimeOff((t) => [...t, j.timeOff].sort((a, b) => a.startAt.localeCompare(b.startAt)))
      setOffStart('')
      setOffEnd('')
      setOffReason('')
      onChanged?.()
    } catch {
      setOffError('Could not add time off.')
    }
  }

  async function removeOff(id: string) {
    setOffError(null)
    try {
      const res = await fetch(`/api/coach/schedule/time-off/${id}`, { method: 'DELETE' })
      if (!res.ok) {
        setOffError(await apiError(res, 'Could not remove time off.'))
        return
      }
      setTimeOff((t) => t.filter((x) => x.id !== id))
      onChanged?.()
    } catch {
      setOffError('Could not remove time off.')
    }
  }

  return (
    <section aria-label="Availability" className="space-y-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="space-y-3">
        <h2 className="text-base font-semibold text-slate-900">Weekly availability</h2>
        <label className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
          Timezone
          <input
            aria-label="Timezone"
            className={`${field} w-56`}
            value={tz}
            onChange={(e) => {
              setSaved(false)
              setTz(e.target.value)
            }}
          />
        </label>
        {loaded && rows.length === 0 ? (
          <p className="text-sm text-slate-500">No windows yet. Add the hours you take sessions.</p>
        ) : null}
        <ul className="space-y-2">
          {rows.map((r, i) => (
            <li key={i} className="flex flex-wrap items-center gap-2">
              <select
                aria-label={`Day ${i + 1}`}
                className={field}
                value={r.dayOfWeek}
                onChange={(e) => update(i, { dayOfWeek: Number(e.target.value) })}
              >
                {DAYS.map((d, n) => (
                  <option key={d} value={n}>
                    {d}
                  </option>
                ))}
              </select>
              <input
                aria-label={`Start ${i + 1}`}
                type="time"
                className={field}
                value={r.start}
                onChange={(e) => update(i, { start: e.target.value })}
              />
              <span className="text-slate-500">to</span>
              <input
                aria-label={`End ${i + 1}`}
                type="time"
                className={field}
                value={r.end}
                onChange={(e) => update(i, { end: e.target.value })}
              />
              <button
                type="button"
                aria-label={`Remove window ${i + 1}`}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                onClick={() => {
                  setSaved(false)
                  setRows((x) => x.filter((_, idx) => idx !== i))
                }}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50"
            onClick={() => {
              setSaved(false)
              setRows((r) => [...r, { dayOfWeek: 1, start: '09:00', end: '17:00' }])
            }}
          >
            <Plus className="h-4 w-4" /> Add window
          </button>
          <button type="button" className={primary} disabled={saving} onClick={save}>
            {saving ? 'Saving...' : 'Save availability'}
          </button>
          {saved ? <span className="text-sm text-emerald-700">Saved.</span> : null}
        </div>
        {error ? (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        ) : null}
      </div>

      <div className="space-y-3 border-t border-slate-100 pt-5">
        <h2 className="text-base font-semibold text-slate-900">Time off</h2>
        {timeOff.length === 0 ? (
          <p className="text-sm text-slate-500">No time off scheduled.</p>
        ) : (
          <ul className="space-y-1.5">
            {timeOff.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-2 text-sm">
                <span>
                  {formatDateTime(new Date(t.startAt), tz)} - {formatDateTime(new Date(t.endAt), tz)}
                  {t.reason ? ` (${t.reason})` : ''}
                </span>
                <button
                  type="button"
                  aria-label={`Remove time off ${t.id}`}
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                  onClick={() => removeOff(t.id)}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs text-slate-600">
            Time off start
            <input
              type="datetime-local"
              aria-label="Time off start"
              className={`${field} block`}
              value={offStart}
              onChange={(e) => setOffStart(e.target.value)}
            />
          </label>
          <label className="text-xs text-slate-600">
            Time off end
            <input
              type="datetime-local"
              aria-label="Time off end"
              className={`${field} block`}
              value={offEnd}
              onChange={(e) => setOffEnd(e.target.value)}
            />
          </label>
          <label className="text-xs text-slate-600">
            Reason
            <input
              aria-label="Time off reason"
              className={`${field} block`}
              value={offReason}
              maxLength={300}
              onChange={(e) => setOffReason(e.target.value)}
            />
          </label>
          <button type="button" className={primary} onClick={addOff}>
            Add time off
          </button>
        </div>
        {offError ? (
          <p role="alert" className="text-sm text-red-600">
            {offError}
          </p>
        ) : null}
      </div>
    </section>
  )
}

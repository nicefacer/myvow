'use client'

import { useEffect, useMemo, useState } from 'react'
import {
  addDays,
  addMonths,
  addWeeks,
  endOfMonth,
  endOfWeek,
  format,
  isSameMonth,
  parse,
  startOfMonth,
  startOfWeek,
} from 'date-fns'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { browserTimezone, dayKey, formatTime, minutesToHHmm, zonedToUtc } from '@/lib/coach/schedule-tz'
import { apptWho, type Appt, type TimeOff, type Win } from './types'

type View = 'month' | 'week' | 'day'

const KEY = 'yyyy-MM-dd'
const toKey = (d: Date) => format(d, KEY)
const fromKey = (k: string) => parse(k, KEY, new Date())

async function getJson<T>(url: string, pick: (j: any) => T, empty: T): Promise<T> {
  try {
    const res = await fetch(url)
    if (!res.ok) return empty
    return pick(await res.json())
  } catch {
    return empty
  }
}

/**
 * Month / week / day calendar of the coach's appointments, rendered in the
 * COACH's timezone (their availability timezone, else the browser's). Days with
 * availability are shaded green, time off amber.
 */
export function ScheduleCalendar({
  initialDate,
  refreshKey = 0,
  onSelectDay,
  onData,
  onOpenAppointment,
}: {
  /** 'yyyy-MM-dd'; defaults to today in the coach's timezone */
  initialDate?: string
  refreshKey?: number
  onSelectDay?: (day: string) => void
  onData?: (d: { appointments: Appt[]; timezone: string; todayKey: string }) => void
  onOpenAppointment?: (a: Appt) => void
}) {
  const [view, setView] = useState<View>('week')
  const [tz, setTz] = useState<string | null>(null)
  const [windows, setWindows] = useState<Win[]>([])
  const [anchor, setAnchor] = useState<Date | null>(initialDate ? fromKey(initialDate) : null)
  const [selected, setSelected] = useState<string | null>(initialDate ?? null)
  const [appts, setAppts] = useState<Appt[]>([])
  const [timeOff, setTimeOff] = useState<TimeOff[]>([])
  const [loading, setLoading] = useState(true)

  // 1. Availability first: it carries the coach's timezone.
  useEffect(() => {
    let alive = true
    void getJson<Win[]>('/api/coach/schedule/availability', (j) => j.availability ?? [], []).then((w) => {
      if (!alive) return
      const zone = w[0]?.timezone || browserTimezone()
      setWindows(w)
      setTz(zone)
      if (!initialDate) {
        setAnchor((cur) => cur ?? fromKey(dayKey(new Date(), zone)))
        setSelected((cur) => cur ?? dayKey(new Date(), zone))
      }
    })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey])

  const days = useMemo(() => {
    if (!anchor) return []
    if (view === 'day') return [anchor]
    const first = view === 'week' ? startOfWeek(anchor) : startOfWeek(startOfMonth(anchor))
    const last = view === 'week' ? endOfWeek(anchor) : endOfWeek(endOfMonth(anchor))
    const out: Date[] = []
    for (let d = first; d <= last; d = addDays(d, 1)) out.push(d)
    return out
  }, [anchor, view])

  const rangeFrom = days[0] ? toKey(days[0]) : null
  const rangeTo = days.length ? toKey(addDays(days[days.length - 1], 1)) : null

  // 2. Appointments + time off for the visible range.
  useEffect(() => {
    if (!tz || !rangeFrom || !rangeTo) return
    let alive = true
    const [fy, fm, fd] = rangeFrom.split('-').map(Number)
    const [ty, tm, td] = rangeTo.split('-').map(Number)
    const from = zonedToUtc(fy, fm, fd, 0, 0, tz).toISOString()
    const to = zonedToUtc(ty, tm, td, 0, 0, tz).toISOString()
    const qs = `from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`
    setLoading(true)
    void Promise.all([
      getJson<Appt[]>(`/api/coach/schedule/appointments?${qs}`, (j) => j.appointments ?? [], []),
      getJson<TimeOff[]>(`/api/coach/schedule/time-off?${qs}`, (j) => j.timeOff ?? [], []),
    ]).then(([a, t]) => {
      if (!alive) return
      setAppts(a)
      setTimeOff(t)
      setLoading(false)
    })
    return () => {
      alive = false
    }
  }, [tz, rangeFrom, rangeTo, refreshKey])

  useEffect(() => {
    if (tz) onData?.({ appointments: appts, timezone: tz, todayKey: dayKey(new Date(), tz) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appts, tz])

  useEffect(() => {
    if (selected) onSelectDay?.(selected)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected])

  const step = (dir: 1 | -1) => {
    if (!anchor) return
    const next =
      view === 'month' ? addMonths(anchor, dir) : view === 'week' ? addWeeks(anchor, dir) : addDays(anchor, dir)
    setAnchor(next)
    setSelected(toKey(next))
  }
  const goToday = () => {
    if (!tz) return
    const t = dayKey(new Date(), tz)
    setAnchor(fromKey(t))
    setSelected(t)
  }

  if (!tz || !anchor) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
        Loading calendar...
      </div>
    )
  }

  const todayKey = dayKey(new Date(), tz)
  const title =
    view === 'month'
      ? format(anchor, 'MMMM yyyy')
      : view === 'week'
        ? `${format(days[0], 'MMM d')} - ${format(days[days.length - 1], 'MMM d, yyyy')}`
        : format(anchor, 'EEEE, MMM d, yyyy')

  const apptsOn = (k: string) =>
    appts
      .filter((a) => dayKey(new Date(a.startAt), tz) === k)
      .sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime())
  const windowsOn = (d: Date) =>
    windows.filter((w) => w.dayOfWeek === d.getDay()).sort((a, b) => a.startMinutes - b.startMinutes)
  const timeOffOn = (d: Date) => {
    const y = d.getFullYear()
    const m = d.getMonth() + 1
    const day = d.getDate()
    const start = zonedToUtc(y, m, day, 0, 0, tz).getTime()
    const end = zonedToUtc(y, m, day + 1, 0, 0, tz).getTime()
    return timeOff.filter((t) => new Date(t.startAt).getTime() < end && new Date(t.endAt).getTime() > start)
  }

  const detailed = view !== 'month'
  const btn = 'rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm hover:bg-slate-50'

  return (
    <section aria-label="Schedule calendar" className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button type="button" aria-label="Previous" className={btn} onClick={() => step(-1)}>
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button type="button" className={btn} onClick={goToday}>
            Today
          </button>
          <button type="button" aria-label="Next" className={btn} onClick={() => step(1)}>
            <ChevronRight className="h-4 w-4" />
          </button>
          <h2 className="ml-2 text-base font-semibold text-slate-900">{title}</h2>
        </div>
        <div className="flex gap-1" role="group" aria-label="Calendar view">
          {(['month', 'week', 'day'] as View[]).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => setView(v)}
              className={`${btn} capitalize ${view === v ? 'bg-slate-900 text-white hover:bg-slate-900' : ''}`}
            >
              {v}
            </button>
          ))}
        </div>
      </div>
      <p className="mt-1 text-xs text-slate-500">
        Times shown in {tz}. <span className="text-emerald-700">Green</span> = available,{' '}
        <span className="text-amber-700">amber</span> = time off.
        {loading ? ' Loading...' : ''}
      </p>

      <div
        className={`mt-3 grid gap-1.5 ${
          view === 'day' ? 'grid-cols-1' : view === 'week' ? 'grid-cols-1 sm:grid-cols-7' : 'grid-cols-7'
        }`}
      >
        {days.map((d) => {
          const k = toKey(d)
          const list = apptsOn(k)
          const wins = windowsOn(d)
          const off = timeOffOn(d)
          const shade = off.length ? 'bg-amber-50' : wins.length ? 'bg-emerald-50' : 'bg-white'
          const outside = view === 'month' && !isSameMonth(d, anchor)
          return (
            <div
              key={k}
              data-testid={`day-${k}`}
              className={`min-h-[5.5rem] rounded-lg border p-1.5 text-xs ${shade} ${
                k === selected ? 'border-indigo-500 ring-1 ring-indigo-500' : 'border-slate-200'
              } ${outside ? 'opacity-50' : ''}`}
            >
              <button
                type="button"
                onClick={() => setSelected(k)}
                aria-label={`Select ${format(d, 'EEEE MMMM d')}`}
                className={`mb-1 block w-full text-left font-medium ${k === todayKey ? 'text-indigo-700' : 'text-slate-700'}`}
              >
                {format(d, view === 'month' ? 'd' : 'EEE d')}
              </button>
              {detailed &&
                wins.map((w, i) => (
                  <div key={i} className="mb-0.5 text-[11px] text-emerald-700">
                    Available {minutesToHHmm(w.startMinutes)}-{minutesToHHmm(w.endMinutes)}
                  </div>
                ))}
              {detailed &&
                off.map((t) => (
                  <div key={t.id} className="mb-0.5 text-[11px] text-amber-700">
                    Time off{t.reason ? `: ${t.reason}` : ''}
                  </div>
                ))}
              <ul className="space-y-0.5">
                {list.map((a) => (
                  <li key={a.id}>
                    <button
                      type="button"
                      onClick={() => onOpenAppointment?.(a)}
                      className={`w-full truncate rounded px-1 py-0.5 text-left ${
                        a.status === 'CANCELLED'
                          ? 'bg-slate-100 text-slate-500 line-through'
                          : 'bg-indigo-100 text-indigo-900 hover:bg-indigo-200'
                      }`}
                    >
                      {formatTime(new Date(a.startAt), tz)} {apptWho(a)}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
      </div>
    </section>
  )
}

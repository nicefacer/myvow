'use client'

import { parse, format } from 'date-fns'
import { dayKey, formatTime } from '@/lib/coach/schedule-tz'
import { apptWho, safeHttpUrl, type Appt } from './types'

/** Per-day list: who the coach has on the selected day, with times and meeting links. */
export function DayAgenda({
  day,
  appointments,
  timezone,
  todayKey,
  onOpen,
}: {
  /** 'yyyy-MM-dd' in the coach's timezone */
  day: string
  appointments: Appt[]
  timezone: string
  todayKey?: string
  onOpen?: (a: Appt) => void
}) {
  const items = appointments
    .filter((a) => dayKey(new Date(a.startAt), timezone) === day)
    .sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime())
  const count = items.filter((a) => a.status !== 'CANCELLED').length
  const label =
    todayKey && day === todayKey ? 'Today' : format(parse(day, 'yyyy-MM-dd', new Date()), 'EEE, MMM d')

  return (
    <section aria-label="Day agenda" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-base font-semibold text-slate-900">
        {label}: {count} {count === 1 ? 'session' : 'sessions'}
      </h2>
      {items.length === 0 ? (
        <p className="mt-2 text-sm text-slate-500">Nothing scheduled.</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {items.map((a) => {
            const link = safeHttpUrl(a.meetingLink)
            const cancelled = a.status === 'CANCELLED'
            const delivered = a.status === 'COMPLETED'
            return (
              <li
                key={a.id}
                className={`rounded-xl border border-slate-100 p-3 text-sm ${cancelled || delivered ? 'opacity-60' : ''}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onOpen?.(a)}
                    className="text-left font-medium text-slate-900 hover:underline"
                  >
                    {apptWho(a)}
                  </button>
                  <span className="shrink-0 text-slate-600">
                    {formatTime(new Date(a.startAt), timezone)} - {formatTime(new Date(a.endAt), timezone)}
                  </span>
                </div>
                <div className="text-slate-500">
                  {a.title}
                  {cancelled ? ' (cancelled)' : ''}
                  {delivered ? ' (delivered)' : ''}
                </div>
                {link ? (
                  <a
                    href={link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="break-all text-indigo-600 hover:underline"
                  >
                    {link}
                  </a>
                ) : a.meetingLink ? (
                  <span className="break-all text-slate-500">{a.meetingLink}</span>
                ) : null}
                {a.location ? <div className="text-slate-500">{a.location}</div> : null}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

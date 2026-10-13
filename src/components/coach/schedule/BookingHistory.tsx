'use client'

/**
 * The coach's booking log and her upcoming sessions.
 *
 * Read-only, next to the BookingRequestsPanel inbox. Both render the same
 * dataset the schedule page renders -- confirmed requests ARE the appointments
 * on the calendar, so there is nothing to keep in sync.
 */

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { CalendarClock, History, Inbox, Video } from 'lucide-react'
import { browserTimezone, formatDateTime } from '@/lib/coach/schedule-tz'

export interface HistoryRow {
  id: string
  status: string
  startAt: string
  serviceTitle: string
  clientDisplayName: string
  appointmentId: string | null
}

export interface UpcomingRow {
  id: string
  title: string
  startAt: string
  endAt: string
  clientDisplayName: string
  meetingLink: string | null
  location: string | null
  fromSelfBooking: boolean
}

const STATUS_STYLE: Record<string, string> = {
  CONFIRMED: 'bg-emerald-50 text-emerald-700',
  DECLINED: 'bg-red-50 text-red-700',
  WITHDRAWN: 'bg-slate-100 text-slate-600',
  PENDING: 'bg-amber-50 text-amber-700',
}

export function BookingHistory({
  history,
  upcoming,
}: {
  history: HistoryRow[]
  upcoming: UpcomingRow[]
}) {
  // UTC first so the server and client markup match, then the coach's own
  // zone after mount -- the pattern BookingRequestsPanel already uses.
  const [tz, setTz] = useState('UTC')
  useEffect(() => setTz(browserTimezone()), [])

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <h2 className="mb-1 flex items-center gap-2 font-semibold text-mv-plum">
          <CalendarClock className="h-5 w-5 text-mv-rose" />
          Coming up
        </h2>
        <p className="mb-5 text-sm text-slate-500">
          Confirmed sessions, newest first. These are the same appointments your{' '}
          <Link href="/coach/provider-dashboard/schedule" className="underline hover:text-mv-plum">
            schedule
          </Link>{' '}
          shows -- confirming a request here puts it there, because it is one record, not two.
        </p>
        {upcoming.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500">Nothing booked yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {upcoming.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-3.5">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900">{row.title}</p>
                  <p className="text-xs text-slate-500">
                    {row.clientDisplayName} &middot; {formatDateTime(new Date(row.startAt), tz)}
                    {row.fromSelfBooking ? ' · booked by the client' : ''}
                  </p>
                </div>
                {row.meetingLink ? (
                  <a
                    href={row.meetingLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-mv-plum hover:bg-mv-mist"
                  >
                    <Video className="h-3.5 w-3.5" /> Join
                  </a>
                ) : row.location ? (
                  <span className="text-xs text-slate-500">{row.location}</span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <h2 className="mb-1 flex items-center gap-2 font-semibold text-mv-plum">
          <History className="h-5 w-5 text-mv-rose" />
          Every request
        </h2>
        <p className="mb-5 text-sm text-slate-500">
          What you confirmed, declined, and what clients withdrew.
        </p>
        {history.length === 0 ? (
          <p className="flex items-center justify-center gap-2 py-6 text-sm text-slate-500">
            <Inbox className="h-4 w-4" /> No decisions yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                  <th className="py-2.5 pr-3 font-semibold">Session</th>
                  <th className="py-2.5 pr-3 font-semibold">Client</th>
                  <th className="py-2.5 pr-3 font-semibold">Service</th>
                  <th className="py-2.5 font-semibold">Outcome</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {history.map((row) => (
                  <tr key={row.id}>
                    <td className="py-3 pr-3 whitespace-nowrap text-slate-700">
                      {formatDateTime(new Date(row.startAt), tz)}
                    </td>
                    <td className="py-3 pr-3 text-slate-700">{row.clientDisplayName}</td>
                    <td className="py-3 pr-3 text-slate-700">{row.serviceTitle}</td>
                    <td className="py-3">
                      <span
                        className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                          STATUS_STYLE[row.status] ?? 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {row.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}

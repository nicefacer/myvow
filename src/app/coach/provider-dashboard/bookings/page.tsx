import type { Metadata } from 'next'
import Link from 'next/link'
import { CalendarCheck, Clock, ShieldCheck, Users } from 'lucide-react'
import { requireUser } from '@/lib/session'
import { readBookingsOverview } from '@/lib/coach/bookings-view'
import { BookingRequestsPanel } from '@/components/coach/schedule/BookingRequestsPanel'
import { BookingHistory } from '@/components/coach/schedule/BookingHistory'

export const metadata: Metadata = { title: 'My Bookings | MyVow Coach' }
export const dynamic = 'force-dynamic'

/**
 * My Bookings.
 *
 * The same dataset My Schedule renders, read a second way: the inbox of
 * pending requests, the sessions they became, and the log of what was
 * decided. Confirming a request here puts the appointment on the schedule
 * because it IS the schedule's row -- see lib/coach/bookings-view.ts.
 */
export default async function CoachBookingsPage() {
  const user = await requireUser('/auth/o/login')
  const overview = await readBookingsOverview(user.id)

  const stats = [
    { icon: Clock, label: 'Awaiting you', value: overview.counts.pending },
    { icon: CalendarCheck, label: 'Coming up', value: overview.counts.upcoming },
    { icon: ShieldCheck, label: 'Completed', value: overview.counts.completed },
    { icon: Users, label: 'Confirmed in all', value: overview.counts.confirmed },
  ]

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-gray-900">My Bookings</h1>
        <p className="mt-1 max-w-2xl text-sm text-gray-500">
          Requests from clients, the sessions they turned into, and what you decided. Your{' '}
          <Link href="/coach/provider-dashboard/schedule" className="underline hover:text-mv-plum">
            schedule
          </Link>{' '}
          and this page read the same bookings, so the times you open there are the times clients
          can ask for here.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((stat) => (
          <div
            key={stat.label}
            className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-white px-5 py-4"
          >
            <div className="rounded-xl bg-mv-mist p-2.5">
              <stat.icon className="h-5 w-5 text-mv-plum" />
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                {stat.label}
              </p>
              <p className="text-2xl font-bold text-plum-950">{stat.value}</p>
            </div>
          </div>
        ))}
      </div>

      <BookingRequestsPanel
        requests={overview.pending.map((row) => ({
          id: row.id,
          serviceTitle: row.serviceTitle,
          clientDisplayName: row.clientDisplayName,
          startAt: row.startAt.toISOString(),
          endAt: row.endAt.toISOString(),
          note: row.note,
        }))}
      />

      <BookingHistory
        history={overview.history.map((row) => ({
          id: row.id,
          status: row.status,
          startAt: row.startAt.toISOString(),
          serviceTitle: row.serviceTitle,
          clientDisplayName: row.clientDisplayName,
          appointmentId: row.appointmentId,
        }))}
        upcoming={overview.upcoming.map((row) => ({
          id: row.id,
          title: row.title,
          startAt: row.startAt.toISOString(),
          endAt: row.endAt.toISOString(),
          clientDisplayName: row.clientDisplayName,
          meetingLink: row.meetingLink,
          location: row.location,
          fromSelfBooking: row.fromSelfBooking,
        }))}
      />
    </div>
  )
}

import { CalendarDays, Clock, MapPin, Users } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/session'
import { format } from 'date-fns'
import { Badge } from '@/components/ui/badge'

export const metadata = { title: 'My Schedule | MyVow' }

export const dynamic = 'force-dynamic'

/**
 * Schedule is driven by the Event model. There is no per-coach Appointment
 * table, so this shows the real upcoming events the practice is running.
 */
export default async function CoachSchedulePage() {
  await requireUser('/auth/o/login')

  const now = new Date()
  const horizon = new Date(now.getTime() + 60 * 24 * 60 * 60 * 1000)

  const [upcoming, past] = await Promise.all([
    prisma.event.findMany({
      where: { startDate: { gte: now, lte: horizon } },
      orderBy: { startDate: 'asc' },
      include: { _count: { select: { registrations: true } } },
    }),
    prisma.event.findMany({
      where: { startDate: { lt: now } },
      orderBy: { startDate: 'desc' },
      take: 5,
      include: { _count: { select: { registrations: true } } },
    }),
  ])

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">My Schedule</h1>
        <p className="text-slate-500 mt-1">Everything on the calendar for the next 60 days.</p>
      </div>

      <section className="space-y-3">
        <h2 className="font-bold text-slate-900">Upcoming</h2>
        {upcoming.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center">
            <CalendarDays className="w-10 h-10 text-slate-300 mx-auto mb-4" />
            <p className="text-sm text-slate-500">Nothing scheduled in the next 60 days.</p>
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100 overflow-hidden">
            {upcoming.map((event) => (
              <div key={event.id} className="p-5 flex flex-col sm:flex-row sm:items-center gap-4">
                <div className="w-14 h-14 rounded-xl bg-mv-mist flex flex-col items-center justify-center shrink-0">
                  <span className="text-xs font-semibold text-mv-plum/60 uppercase">
                    {format(event.startDate, 'MMM')}
                  </span>
                  <span className="text-lg font-bold text-mv-plum leading-none">
                    {format(event.startDate, 'd')}
                  </span>
                </div>

                <div className="flex-1 min-w-0">
                  <h3 className="font-bold text-slate-900">{event.title}</h3>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 mt-1">
                    <span className="flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" />
                      {format(event.startDate, 'HH:mm')}
                    </span>
                    {event.location && (
                      <span className="flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5" />
                        {event.location}
                      </span>
                    )}
                    <span className="flex items-center gap-1">
                      <Users className="w-3.5 h-3.5" />
                      {event._count.registrations} registered
                    </span>
                  </div>
                </div>

                <Badge variant="outline" className="text-xs shrink-0">
                  {event.status}
                </Badge>
              </div>
            ))}
          </div>
        )}
      </section>

      {past.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-bold text-slate-900">Recently finished</h2>
          <div className="rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100 overflow-hidden">
            {past.map((event) => (
              <div key={event.id} className="p-4 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="font-medium text-slate-800 truncate">{event.title}</p>
                  <p className="text-xs text-slate-400">
                    {format(event.startDate, 'd MMM yyyy')}
                  </p>
                </div>
                <span className="text-xs text-slate-500 shrink-0">
                  {event._count.registrations} attended
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}

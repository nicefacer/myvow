import Link from 'next/link'
import { CalendarDays, MapPin } from 'lucide-react'
import type { DirectoryEvent } from '@/lib/listings/directory'

/** Upcoming published events (Slice 25c), as shown on /events, for the coach dashboard. */
export function EventDirectory({ events, emptyText }: { events: DirectoryEvent[]; emptyText?: string }) {
  if (events.length === 0) {
    return <p className="py-6 text-sm text-slate-500">{emptyText ?? 'No upcoming events are listed yet.'}</p>
  }
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {events.map((e) => (
        <Link
          key={e.id}
          href={`/events/${e.slug}`}
          className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-5 transition hover:border-plum-300"
        >
          <div className="flex flex-wrap items-center gap-2">
            {e.featured && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">Featured</span>}
            <span className="rounded-full bg-plum-50 px-2 py-0.5 text-xs text-plum-800">{e.category}</span>
            <span className="ml-auto text-sm font-semibold text-slate-900">{e.isFree ? 'Free' : 'Paid'}</span>
          </div>
          <h3 className="font-semibold text-slate-900">{e.title}</h3>
          <p className="line-clamp-3 text-sm text-slate-600">{e.description}</p>
          <p className="flex items-center gap-1.5 text-xs text-slate-500">
            <CalendarDays className="h-3.5 w-3.5" /> {new Date(e.startDate).toLocaleString()}
          </p>
          {e.location && (
            <p className="flex items-center gap-1.5 text-xs text-slate-500">
              <MapPin className="h-3.5 w-3.5" /> {e.location}
            </p>
          )}
        </Link>
      ))}
    </div>
  )
}

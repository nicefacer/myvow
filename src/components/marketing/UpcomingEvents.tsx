import Link from 'next/link'
import { Calendar, MapPin, Clock, Users, Video, ArrowRight } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { sampleEventsByDate, isOnline, type DisplayEvent } from '@/lib/events-directory'

/**
 * Upcoming events section for the homepage.
 *
 * Reads published, future events from the database and falls back to the
 * sample set while the table is empty — the same contract the /events page
 * uses, so the two never disagree.
 */

/** Keys match the EventType enum in prisma/schema.prisma. */
const TYPE_STYLE: Record<string, string> = {
  WORKSHOP: 'bg-rose-200 text-plum-900',
  SEMINAR: 'bg-plum-100 text-plum-800',
  CONFERENCE: 'bg-rose-100 text-rose-700',
  RETREAT: 'bg-leaf-100 text-leaf-700',
  WEBINAR: 'bg-mv-mist text-mv-plum',
  COMMUNITY_EVENT: 'bg-plum-100 text-plum-700',
}

export async function UpcomingEvents({ limit = 3 }: { limit?: number }) {
  let events: DisplayEvent[] = []
  let usingSamples = false

  try {
    const live = await prisma.event.findMany({
      where: { status: 'PUBLISHED', startDate: { gte: new Date() } },
      orderBy: { startDate: 'asc' },
      take: limit,
      include: { _count: { select: { registrations: true, volunteers: true } } },
    })

    if (live.length > 0) {
      events = live.map((event) => ({
        id: event.id,
        title: event.title,
        slug: event.slug,
        description: event.description,
        eventType: event.eventType,
        category: event.category,
        startDate: event.startDate.toISOString(),
        endDate: event.endDate.toISOString(),
        location: event.location,
        capacity: event.capacity,
        isFree: event.isFree,
        status: event.status,
        _count: event._count,
      }))
    } else {
      events = sampleEventsByDate().slice(0, limit)
      usingSamples = true
    }
  } catch {
    // Database unavailable — still show something rather than a blank band.
    events = sampleEventsByDate().slice(0, limit)
    usingSamples = true
  }

  return (
    <section id="events" className="py-24 mv-gradient-mist border-t border-mv-plum/10">
      <div className="container px-4">
        <div className="text-center max-w-3xl mx-auto mb-14">
          <span className="text-xs sm:text-sm uppercase tracking-[0.2em] text-mv-rose-ink font-semibold">
            What&apos;s coming up
          </span>
          <h2 className="text-3xl md:text-5xl font-serif font-bold text-mv-plum mt-3 mb-4 leading-tight">
            Come and sit with us.
          </h2>
          <p className="text-mv-ink/70 text-lg">
            Workshops, retreats and quiet evenings of prayer — in person and online. You do not need
            to arrive with anything figured out.
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-3 max-w-6xl mx-auto">
          {events.map((event) => {
            const date = new Date(event.startDate)
            const month = date.toLocaleDateString('en', { month: 'short' })
            const day = date.getDate()
            const time = date.toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit' })

            return (
              <article
                key={event.id}
                className="rounded-3xl border border-mv-plum/10 bg-white p-6 flex flex-col hover:border-mv-rose/50 hover:shadow-xl hover:shadow-mv-plum/5 transition-all"
              >
                <div className="flex items-start gap-4 mb-4">
                  <div className="w-16 h-16 rounded-2xl bg-mv-mist border border-mv-plum/10 flex flex-col items-center justify-center shrink-0">
                    <span className="text-[11px] font-bold text-mv-plum/75 uppercase tracking-wide">
                      {month}
                    </span>
                    <span className="text-2xl font-bold text-mv-plum leading-none">{day}</span>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                      <span
                        className={`text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                          TYPE_STYLE[event.eventType] ?? 'bg-gray-100 text-gray-700'
                        }`}
                      >
                        {event.eventType.replace('_', ' ')}
                      </span>
                      {isOnline(event) && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-mv-mist text-mv-plum/80">
                          <Video className="w-3 h-3" />
                          Online
                        </span>
                      )}
                    </div>
                    <h3 className="font-semibold text-mv-plum leading-snug">{event.title}</h3>
                  </div>
                </div>

                <p className="text-sm text-mv-ink/70 leading-relaxed line-clamp-3 flex-1">
                  {event.description}
                </p>

                <div className="flex flex-wrap gap-x-4 gap-y-1.5 mt-5 text-xs text-mv-ink/65">
                  <span className="flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" />
                    {time}
                  </span>
                  {event.location && (
                    <span className="flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5" />
                      {event.location}
                    </span>
                  )}
                  <span className="flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5" />
                    {event._count.registrations} going
                  </span>
                </div>

                <Link
                  href={`/events/${event.slug}`}
                  className="mt-5 inline-flex items-center justify-center gap-2 w-full rounded-xl border border-mv-plum/15 px-5 py-3 text-sm font-semibold text-mv-plum hover:bg-mv-mist transition min-h-[44px]"
                >
                  Details
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </article>
            )
          })}
        </div>

        <div className="text-center mt-12">
          <Link
            href="/events"
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-mv-plum text-white px-7 py-4 text-base font-semibold hover:bg-mv-plum-soft transition min-h-[48px]"
          >
            <Calendar className="w-4 h-4" />
            See all events
          </Link>

          {usingSamples && (
            <p className="text-xs text-mv-ink/65 mt-4">
              Showing sample events until the first ones are published.
            </p>
          )}
        </div>
      </div>
    </section>
  )
}

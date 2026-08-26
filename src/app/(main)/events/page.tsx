'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Calendar, MapPin, Users, Clock, Video, ChevronRight } from 'lucide-react'
import { sampleEventsByDate, isOnline, type DisplayEvent } from '@/lib/events-directory'

/** Keys match the EventType enum in prisma/schema.prisma. */
const EVENT_TYPE_COLORS: Record<string, string> = {
  WORKSHOP: 'bg-rose-200 text-plum-900',
  SEMINAR: 'bg-plum-100 text-plum-800',
  CONFERENCE: 'bg-rose-100 text-rose-700',
  RETREAT: 'bg-leaf-100 text-leaf-700',
  WEBINAR: 'bg-mv-mist text-mv-plum',
  COMMUNITY_EVENT: 'bg-plum-100 text-plum-700',
}

const TYPES = [
  'All',
  'WORKSHOP',
  'SEMINAR',
  'CONFERENCE',
  'RETREAT',
  'WEBINAR',
  'COMMUNITY_EVENT',
] as const

function label(type: string): string {
  if (type === 'All') return 'All'
  return type
    .split('_')
    .map((word) => word.charAt(0) + word.slice(1).toLowerCase())
    .join(' ')
}

export default function EventsPage() {
  const [events, setEvents] = useState<DisplayEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<string>()
  // True while showing stand-in events because nothing is published yet.
  const [usingSamples, setUsingSamples] = useState(false)

  useEffect(() => {
    let cancelled = false
    setLoading(true)

    const params = new URLSearchParams({ upcoming: 'true' })
    if (filter) params.set('type', filter)

    const fallback = () => {
      const samples = sampleEventsByDate().filter((e) => !filter || e.eventType === filter)
      setEvents(samples)
      setUsingSamples(true)
    }

    fetch(`/api/events?${params}`)
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return
        const live: DisplayEvent[] = data.events ?? []

        if (live.length > 0) {
          setEvents(live)
          setUsingSamples(false)
        } else {
          // Nothing seeded yet — real events replace these as soon as they exist.
          fallback()
        }
      })
      .catch(() => {
        if (!cancelled) fallback()
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [filter])

  return (
    <div className="min-h-screen bg-mv-mist-soft">
      <section className="mv-gradient-hero text-white py-16">
        <div className="container mx-auto px-4 text-center">
          <Calendar className="h-10 w-10 mx-auto mb-4 text-mv-rose" />
          <h1 className="text-4xl font-bold font-serif mb-4">Upcoming Events</h1>
          <p className="text-white/75 max-w-2xl mx-auto">
            Workshops, retreats and quiet evenings of prayer. All are welcome.
          </p>
        </div>
      </section>

      <div className="container mx-auto px-4 py-8">
        <div className="flex gap-2 flex-wrap mb-8">
          {TYPES.map((t) => {
            const value = t === 'All' ? undefined : t
            return (
              <Button
                key={t}
                size="sm"
                variant={filter === value ? 'default' : 'outline'}
                onClick={() => setFilter(value)}
              >
                {label(t)}
              </Button>
            )
          })}
        </div>

        {usingSamples && !loading && events.length > 0 && (
          <p className="text-xs text-mv-ink/60 bg-rose-50 border border-rose-200 rounded-xl px-4 py-3 mb-6">
            Showing sample events — none have been published yet. Real events replace these as soon
            as they are created in the admin panel.
          </p>
        )}

        {loading ? (
          <div className="space-y-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Card key={i} className="animate-pulse">
                <CardContent className="flex gap-6 p-6">
                  <div className="w-24 h-24 bg-gray-200 rounded-lg" />
                  <div className="flex-1 space-y-2">
                    <div className="h-5 bg-gray-200 rounded w-1/2" />
                    <div className="h-4 bg-gray-200 rounded w-3/4" />
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        ) : events.length === 0 ? (
          <div className="text-center py-20 text-mv-ink/50">
            <Calendar className="h-12 w-12 mx-auto mb-4 opacity-50" />
            <p className="text-lg">No upcoming events</p>
            <p className="text-sm">Try a different category, or check back soon.</p>
          </div>
        ) : (
          <div className="space-y-4">
            {events.map((event) => {
              const date = new Date(event.startDate)
              const month = date.toLocaleDateString('en', { month: 'short' })
              const day = date.getDate()
              const time = date.toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit' })

              return (
                <Card key={event.id} className="hover:shadow-md transition-shadow">
                  <CardContent className="flex flex-col sm:flex-row gap-6 p-6">
                    <div className="w-20 h-20 bg-mv-mist rounded-lg flex flex-col items-center justify-center flex-shrink-0 border border-mv-plum/10">
                      <span className="text-xs font-semibold text-mv-plum/70 uppercase">
                        {month}
                      </span>
                      <span className="text-2xl font-bold text-mv-plum">{day}</span>
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <Badge
                          className={
                            EVENT_TYPE_COLORS[event.eventType] ?? 'bg-gray-100 text-gray-700'
                          }
                          variant="outline"
                        >
                          {label(event.eventType)}
                        </Badge>
                        {isOnline(event) && (
                          <Badge variant="outline" className="gap-1">
                            <Video className="h-3 w-3" />
                            Online
                          </Badge>
                        )}
                        {event.isFree && (
                          <Badge variant="outline" className="text-mv-leaf border-mv-leaf/40">
                            Free
                          </Badge>
                        )}
                      </div>

                      <h3 className="text-lg font-bold text-mv-plum">{event.title}</h3>
                      <p className="text-sm text-mv-ink/70 line-clamp-2 mt-1">{event.description}</p>

                      <div className="flex flex-wrap gap-4 mt-2 text-xs text-mv-ink/55">
                        <span className="flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {time}
                        </span>
                        {event.location && (
                          <span className="flex items-center gap-1">
                            <MapPin className="h-3 w-3" />
                            {event.location}
                          </span>
                        )}
                        <span className="flex items-center gap-1">
                          <Users className="h-3 w-3" />
                          {event._count.registrations} registered
                        </span>
                        {event.capacity && (
                          <span>
                            {event._count.registrations}/{event.capacity} spots
                          </span>
                        )}
                      </div>
                    </div>

                    <Link href={`/events/${event.slug}`} className="self-center shrink-0">
                      <Button variant="outline" size="sm" className="gap-1">
                        Details <ChevronRight className="h-3 w-3" />
                      </Button>
                    </Link>
                  </CardContent>
                </Card>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

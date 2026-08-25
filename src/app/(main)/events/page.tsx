'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Calendar, MapPin, Users, Clock, Video, ChevronRight } from 'lucide-react'

interface Event {
  id: string; title: string; slug: string; description: string
  type: string; startDate: string; endDate?: string
  location?: string; isVirtual: boolean; virtualLink?: string
  capacity?: number; image?: string; status: string
  _count: { registrations: number; volunteers: number }
}

const EVENT_TYPE_COLORS: Record<string, string> = {
  WORSHIP: 'bg-purple-100 text-purple-700',
  CONFERENCE: 'bg-blue-100 text-blue-700',
  RETREAT: 'bg-green-100 text-green-700',
  WORKSHOP: 'bg-rose-100 text-plum-900',
  COMMUNITY: 'bg-pink-100 text-pink-700',
  FUNDRAISER: 'bg-red-100 text-red-700',
  OTHER: 'bg-gray-100 text-gray-700',
}

export default function EventsPage() {
  const [events, setEvents] = useState<Event[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<string>()

  useEffect(() => {
    const params = new URLSearchParams({ upcoming: 'true' })
    if (filter) params.set('type', filter)
    fetch(`/api/events?${params}`)
      .then(r => r.json())
      .then(data => setEvents(data.events))
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [filter])

  const types = ['All', 'WORSHIP', 'CONFERENCE', 'RETREAT', 'WORKSHOP', 'COMMUNITY', 'FUNDRAISER']

  return (
    <div className="min-h-screen bg-gray-50">
      <section className="bg-gradient-to-r from-plum-800 to-plum-900 text-white py-16">
        <div className="container mx-auto px-4 text-center">
          <Calendar className="h-10 w-10 mx-auto mb-4" />
          <h1 className="text-4xl font-bold font-serif mb-4">Upcoming Events</h1>
          <p className="text-rose-200 max-w-2xl mx-auto">Join us for worship, community, and growth. All are welcome!</p>
        </div>
      </section>

      <div className="container mx-auto px-4 py-8">
        <div className="flex gap-2 flex-wrap mb-8">
          {types.map(t => (
            <Button
              key={t} size="sm"
              variant={filter === (t === 'All' ? undefined : t) ? 'default' : 'outline'}
              onClick={() => setFilter(t === 'All' ? undefined : t)}
            >
              {t.charAt(0) + t.slice(1).toLowerCase()}
            </Button>
          ))}
        </div>

        {loading ? (
          <div className="space-y-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Card key={i} className="animate-pulse"><CardContent className="flex gap-6 p-6"><div className="w-24 h-24 bg-gray-200 rounded-lg" /><div className="flex-1 space-y-2"><div className="h-5 bg-gray-200 rounded w-1/2" /><div className="h-4 bg-gray-200 rounded w-3/4" /></div></CardContent></Card>
            ))}
          </div>
        ) : events.length === 0 ? (
          <div className="text-center py-20 text-gray-500">
            <Calendar className="h-12 w-12 mx-auto mb-4 opacity-50" />
            <p className="text-lg">No upcoming events</p>
            <p className="text-sm">Stay tuned for new events!</p>
          </div>
        ) : (
          <div className="space-y-4">
            {events.map(event => {
              const date = new Date(event.startDate)
              const month = date.toLocaleDateString('en', { month: 'short' })
              const day = date.getDate()
              const time = date.toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit' })

              return (
                <Card key={event.id} className="hover:shadow-md transition-shadow">
                  <CardContent className="flex gap-6 p-6">
                    <div className="w-20 h-20 bg-rose-50 rounded-lg flex flex-col items-center justify-center flex-shrink-0 border border-rose-200">
                      <span className="text-xs font-semibold text-plum-800 uppercase">{month}</span>
                      <span className="text-2xl font-bold text-plum-900">{day}</span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <Badge className={EVENT_TYPE_COLORS[event.type] ?? EVENT_TYPE_COLORS.OTHER} variant="outline">
                          {event.type}
                        </Badge>
                        {event.isVirtual && <Badge variant="outline" className="gap-1"><Video className="h-3 w-3" />Virtual</Badge>}
                      </div>
                      <h3 className="text-lg font-bold">{event.title}</h3>
                      <p className="text-sm text-gray-600 line-clamp-1 mt-1">{event.description}</p>
                      <div className="flex flex-wrap gap-4 mt-2 text-xs text-gray-500">
                        <span className="flex items-center gap-1"><Clock className="h-3 w-3" />{time}</span>
                        {event.location && <span className="flex items-center gap-1"><MapPin className="h-3 w-3" />{event.location}</span>}
                        <span className="flex items-center gap-1"><Users className="h-3 w-3" />{event._count.registrations} registered</span>
                        {event.capacity && <span>{event._count.registrations}/{event.capacity} spots</span>}
                      </div>
                    </div>
                    <Link href={`/events/${event.slug}`} className="self-center">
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

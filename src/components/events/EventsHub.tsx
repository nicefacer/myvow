'use client'

import { useEffect, useState, useCallback } from 'react'
import { Loader2, CalendarDays, MapPin, Megaphone } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { formatDate, formatCurrency } from '@/lib/utils'
import { PromoteListingPanel } from '@/components/promotions/PromoteListingPanel'

type EventSummary = {
  id: string
  title: string
  slug: string
  startDate: string
  location: string | null
  isFree: boolean
  boostedUntil: string | null
  _count: { registrations: number }
}

type Registration = {
  id: string
  status: string
  amountPaid: string | number
  ticketTier: string | null
  event: { title: string; slug: string; startDate: string; location: string | null }
}

/**
 * Events, shared by all three role dashboards: browse + book + pay, track my
 * registrations, and "Promote my event" (inquiry -> admin approval -> fee ->
 * publish, via PromoteListingPanel/PromotionRequest).
 */
export function EventsHub({ basePath }: { basePath: string }) {
  const [tab, setTab] = useState('browse')
  const [events, setEvents] = useState<EventSummary[]>([])
  const [eventsLoading, setEventsLoading] = useState(true)
  const [mine, setMine] = useState<Registration[]>([])
  const [mineLoading, setMineLoading] = useState(false)
  const [registeringId, setRegisteringId] = useState<string | null>(null)
  const [message, setMessage] = useState('')

  const loadEvents = useCallback(async () => {
    setEventsLoading(true)
    try {
      const res = await fetch('/api/events?upcoming=true&limit=20')
      const data = await res.json()
      setEvents(data.events ?? [])
    } finally {
      setEventsLoading(false)
    }
  }, [])

  const loadMine = useCallback(async () => {
    setMineLoading(true)
    try {
      const res = await fetch('/api/events/mine')
      const data = await res.json()
      setMine(data.registrations ?? [])
    } finally {
      setMineLoading(false)
    }
  }, [])

  useEffect(() => { loadEvents() }, [loadEvents])
  useEffect(() => { if (tab === 'mine') loadMine() }, [tab, loadMine])

  async function register(eventId: string) {
    setMessage('')
    setRegisteringId(eventId)
    try {
      const res = await fetch(`/api/events/${eventId}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setMessage(data.error ?? 'Could not register.')
        setRegisteringId(null)
        return
      }
      if (data.requiresPayment) {
        const checkoutRes = await fetch('/api/checkout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: 'event', registrationId: data.registration.id }),
        })
        const checkoutData = await checkoutRes.json().catch(() => ({}))
        if (checkoutData.url) {
          window.location.href = checkoutData.url
          return
        }
        setMessage(checkoutData.error ?? 'Could not start checkout.')
      } else {
        setMessage('You are registered!')
        loadEvents()
      }
    } finally {
      setRegisteringId(null)
    }
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-mv-plum">Events</h1>
        <p className="text-slate-500 mt-1">Browse and book upcoming events, or promote your own.</p>
      </div>

      {message && (
        <p className="text-sm text-plum-700 bg-plum-50 border border-plum-200 rounded-xl px-4 py-3">{message}</p>
      )}

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="browse">Browse</TabsTrigger>
          <TabsTrigger value="mine">My registrations</TabsTrigger>
          <TabsTrigger value="promote"><Megaphone className="w-3.5 h-3.5 mr-1 inline" />Promote my event</TabsTrigger>
        </TabsList>

        <TabsContent value="browse">
          {eventsLoading ? (
            <div className="flex justify-center py-10">
              <Loader2 className="w-6 h-6 animate-spin text-plum-400" />
            </div>
          ) : events.length === 0 ? (
            <p className="text-sm text-slate-500 py-6">No upcoming events right now.</p>
          ) : (
            <div className="grid gap-4 mt-4">
              {events.map((event) => (
                <Card key={event.id}>
                  <CardContent className="p-6 flex items-start justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="font-semibold text-slate-900">{event.title}</p>
                        {event.boostedUntil && new Date(event.boostedUntil) > new Date() && (
                          <Badge variant="warning">Featured</Badge>
                        )}
                      </div>
                      <p className="text-sm text-slate-500 mt-1 flex items-center gap-1.5">
                        <CalendarDays className="w-3.5 h-3.5" /> {formatDate(event.startDate)}
                      </p>
                      {event.location && (
                        <p className="text-sm text-slate-500 flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5" /> {event.location}
                        </p>
                      )}
                    </div>
                    <Button size="sm" disabled={registeringId === event.id} onClick={() => register(event.id)}>
                      {registeringId === event.id ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : event.isFree ? (
                        'Register free'
                      ) : (
                        'Book & pay'
                      )}
                    </Button>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="mine">
          {mineLoading ? (
            <div className="flex justify-center py-10">
              <Loader2 className="w-6 h-6 animate-spin text-plum-400" />
            </div>
          ) : mine.length === 0 ? (
            <p className="text-sm text-slate-500 py-6">No registrations yet.</p>
          ) : (
            <div className="grid gap-3 mt-4">
              {mine.map((r) => (
                <Card key={r.id}>
                  <CardContent className="p-5 flex items-center justify-between gap-4">
                    <div>
                      <p className="font-medium text-slate-900">{r.event.title}</p>
                      <p className="text-xs text-slate-400 mt-1">{formatDate(r.event.startDate)}</p>
                    </div>
                    <div className="text-right">
                      <Badge variant={r.status === 'confirmed' ? 'success' : 'outline'}>{r.status}</Badge>
                      {Number(r.amountPaid) > 0 && (
                        <p className="text-xs text-slate-400 mt-1">{formatCurrency(Number(r.amountPaid))}</p>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="promote">
          <PromoteListingPanel entityType="EVENT" />
        </TabsContent>
      </Tabs>
    </div>
  )
}

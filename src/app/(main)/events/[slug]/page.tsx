'use client'

import { useState, useEffect } from 'react'
import { useParams } from 'next/navigation'
import { useSession } from 'next-auth/react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Calendar, MapPin, Users, Clock, Video, Share2, ExternalLink } from 'lucide-react'
import Link from 'next/link'

export default function EventDetailPage() {
  const params = useParams()
  const { data: session } = useSession()
  const [event, setEvent] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [registering, setRegistering] = useState(false)
  const [registered, setRegistered] = useState(false)

  useEffect(() => {
    fetch(`/api/events?slug=${params.slug}`)
      .then(r => r.json())
      .then(data => {
        const e = data.events?.[0]
        setEvent(e)
      })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [params.slug])

  async function handleRegister() {
    if (!event) return
    setRegistering(true)
    try {
      const res = await fetch(`/api/events/${event.id}/register`, { method: 'POST' })
      if (res.ok) setRegistered(true)
    } catch {}
    setRegistering(false)
  }

  if (loading) return <div className="container mx-auto px-4 py-16 text-center">Loading...</div>
  if (!event) return <div className="container mx-auto px-4 py-16 text-center"><h2 className="text-2xl font-bold">Event Not Found</h2><Link href="/events"><Button className="mt-4">Back to Events</Button></Link></div>

  const date = new Date(event.startDate)

  return (
    <div className="container mx-auto px-4 py-8 max-w-4xl">
      <Link href="/events" className="text-gray-600 hover:text-plum-800 text-sm mb-4 inline-block">&larr; Back to Events</Link>

      <div className="grid md:grid-cols-3 gap-8">
        <div className="md:col-span-2 space-y-6">
          <div>
            <Badge className="mb-2">{event.type}</Badge>
            <h1 className="text-3xl font-bold font-serif">{event.title}</h1>
          </div>

          <div className="prose max-w-none">
            <p className="text-gray-600 leading-relaxed">{event.description}</p>
          </div>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader><CardTitle>Event Details</CardTitle></CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="flex items-center gap-3">
                <Calendar className="h-4 w-4 text-plum-800" />
                <span>{date.toLocaleDateString('en', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</span>
              </div>
              <div className="flex items-center gap-3">
                <Clock className="h-4 w-4 text-plum-800" />
                <span>{date.toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit' })}</span>
              </div>
              {event.location && (
                <div className="flex items-center gap-3">
                  <MapPin className="h-4 w-4 text-plum-800" />
                  <span>{event.location}</span>
                </div>
              )}
              {event.isVirtual && event.virtualLink && (
                <div className="flex items-center gap-3">
                  <Video className="h-4 w-4 text-plum-800" />
                  <a href={event.virtualLink} className="text-blue-600 hover:underline flex items-center gap-1">
                    Join Online <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              )}
              {event.capacity && (
                <div className="flex items-center gap-3">
                  <Users className="h-4 w-4 text-plum-800" />
                  <span>{event._count?.registrations ?? 0} / {event.capacity} spots filled</span>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-6 space-y-3">
              {session ? (
                registered ? (
                  <Button className="w-full" disabled>Registered!</Button>
                ) : (
                  <Button className="w-full" onClick={handleRegister} disabled={registering}>
                    {registering ? 'Registering...' : 'Register Now'}
                  </Button>
                )
              ) : (
                <Link href="/auth/c/login"><Button className="w-full">Login to Register</Button></Link>
              )}
              <Button variant="outline" className="w-full gap-2"><Share2 className="h-4 w-4" />Share Event</Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}

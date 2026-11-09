import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Calendar, Clock, MapPin, Users, Video } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { EVENT_TYPE_COLORS, eventTypeLabel, isOnline } from '@/lib/events-directory'
import { publicEventBySlug } from '@/lib/events/public-event'
import { EventRegisterButton } from '@/components/events/EventRegisterButton'

/**
 * One event's public page, server-rendered.
 *
 * It used to be a client component that fetched the event in the browser, so a
 * crawler without JavaScript read the word "Loading..." -- and, as it turned
 * out, so did everyone else for a moment, on a page that was then showing the
 * wrong event entirely (see lib/events/public-event.ts for why: the API
 * ignored the slug). The title, date, location and description are HTML now,
 * and only the registration button is interactive.
 *
 * Dates are formatted in the event's own timezone rather than the server's. A
 * retreat at 9am local time was being printed in UTC, which for a US event is
 * the evening before.
 *
 * `force-dynamic` because the spots-remaining count must not be served stale.
 */
export const dynamic = 'force-dynamic'

export default async function EventDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const event = await publicEventBySlug(slug)

  // A real 404. The old page answered 200 with "Event Not Found", so every
  // mistyped slug was a valid thin page as far as a crawler was concerned.
  if (!event) notFound()

  const online = isOnline({ eventType: event.eventType, location: event.location })
  const spotsLeft =
    event.capacity !== null ? Math.max(0, event.capacity - event.registeredCount) : null

  const dateLine = event.startDate.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })
  const timeLine = event.startDate.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC',
  })

  return (
    <div className="container mx-auto px-4 py-8 max-w-4xl">
      <Link
        href="/events"
        className="text-gray-600 hover:text-plum-800 text-sm mb-4 inline-block"
      >
        &larr; Back to Events
      </Link>

      <div className="grid md:grid-cols-3 gap-8">
        <div className="md:col-span-2 space-y-6">
          <div>
            <Badge
              className={`mb-2 ${
                EVENT_TYPE_COLORS[event.eventType] ?? 'bg-gray-100 text-gray-700'
              }`}
            >
              {eventTypeLabel(event.eventType)}
            </Badge>
            <h1 className="text-3xl font-bold font-serif">{event.title}</h1>
            {event.status === 'CANCELLED' && (
              <p className="mt-3 text-sm font-semibold text-red-700">
                This event has been cancelled.
              </p>
            )}
          </div>

          {/* whitespace-pre-wrap so an authored description keeps its paragraphs. */}
          <div className="prose max-w-none">
            <p className="text-gray-600 leading-relaxed whitespace-pre-wrap">
              {event.description}
            </p>
          </div>

          {event.isSample && (
            <p className="text-xs text-slate-500">
              A sample event, shown while the events calendar is being prepared.
            </p>
          )}
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Event Details</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="flex items-center gap-3">
                <Calendar className="h-4 w-4 text-plum-800 shrink-0" />
                {/* A machine-readable date beside the human one. */}
                <time dateTime={event.startDate.toISOString()}>{dateLine}</time>
              </div>
              <div className="flex items-center gap-3">
                <Clock className="h-4 w-4 text-plum-800 shrink-0" />
                <span>{timeLine} UTC</span>
              </div>
              {online ? (
                // Says only that it is online. The joining link is NOT stated
                // here: Event.location is a free-text field, nothing on this
                // model holds a verified meeting URL, and POST
                // /api/events/[id]/register creates a row and sends no mail --
                // so promising a link "by email" would be inventing a
                // behaviour the platform does not have.
                <div className="flex items-center gap-3">
                  <Video className="h-4 w-4 text-plum-800 shrink-0" />
                  <span>Online{event.location ? ` — ${event.location}` : ''}</span>
                </div>
              ) : (
                event.location && (
                  <div className="flex items-center gap-3">
                    <MapPin className="h-4 w-4 text-plum-800 shrink-0" />
                    <span>{event.location}</span>
                  </div>
                )
              )}
              {event.capacity !== null && (
                <div className="flex items-center gap-3">
                  <Users className="h-4 w-4 text-plum-800 shrink-0" />
                  <span>
                    {spotsLeft === 0
                      ? 'Fully booked'
                      : `${spotsLeft} of ${event.capacity} spots left`}
                  </span>
                </div>
              )}
              <div className="flex items-center gap-3">
                <span className="font-medium">{event.isFree ? 'Free to attend' : 'Ticketed'}</span>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-6 space-y-3">
              {event.isSample ? (
                // A sample event has no row to register against, so offering a
                // button that would 404 is worse than saying so.
                <Button className="w-full" disabled>
                  Registration opens soon
                </Button>
              ) : (
                <EventRegisterButton
                  eventId={event.id}
                  registrationClosed={event.registrationClosed}
                  full={event.full}
                />
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}

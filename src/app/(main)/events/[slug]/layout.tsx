import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { companyUrl } from '@/lib/company'
import { JsonLd } from '@/components/seo/JsonLd'
import { isOnline } from '@/lib/events-directory'
import { publicEventBySlug } from '@/lib/events/public-event'
import { breadcrumbJsonLd, jsonLdGraph, organizationRef, pageMetadata } from '@/lib/seo'

/**
 * Head and structured data for one event page.
 *
 * Reads through `publicEventBySlug`, the same function the page uses, so the
 * two cannot disagree about which event a slug means or whether it exists.
 * When this layout had its own prisma query it was also the only thing on the
 * page looking the event up by slug at all -- the page itself was fetching an
 * endpoint that ignored the slug and returned whichever event starts next, so
 * the title described one event and the body showed another.
 *
 * An Event node is worth more than most. Google shows the date, the location
 * and whether it is online directly in the listing, and those listings are
 * what a search for "marriage retreat" surfaces. `name`, `startDate` and
 * `location` are required, so an event with no start date emits nothing rather
 * than an invalid node.
 */

type Params = { params: Promise<{ slug: string }> }

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params
  const event = await publicEventBySlug(slug)

  if (!event) {
    return { title: 'Event not found · MyVow', robots: { index: false, follow: true } }
  }

  const when = event.startDate.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })
  const summary = (event.description ?? '').replace(/\s+/g, ' ').trim()

  return pageMetadata({
    title: event.title,
    description: `${when} — ${summary}`.slice(0, 300),
    path: `/events/${event.slug}`,
    keywords: event.category ? [event.category] : undefined,
    image: event.featuredImage ?? undefined,
    // A sample event is a placeholder, not something to put in the index.
    noindex: !event.indexable || event.isSample,
  })
}

export default async function EventLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const [event, nonce] = await Promise.all([
    publicEventBySlug(slug),
    headers().then((h) => h.get('x-nonce') ?? undefined),
  ])

  // No node for a missing event, and none for a sample: structured data is a
  // claim that something real is happening on a given date.
  if (!event || event.isSample) return <>{children}</>

  const url = companyUrl(`/events/${event.slug}`)
  const online = isOnline({ eventType: event.eventType, location: event.location })

  const node: Record<string, unknown> = {
    '@type': 'Event',
    '@id': `${url}#event`,
    name: event.title,
    description: event.description,
    url,
    startDate: event.startDate.toISOString(),
    endDate: event.endDate?.toISOString(),
    eventStatus:
      event.status === 'CANCELLED'
        ? 'https://schema.org/EventCancelled'
        : 'https://schema.org/EventScheduled',
    // Google gets the listing wrong if these two are conflated.
    eventAttendanceMode: online
      ? 'https://schema.org/OnlineEventAttendanceMode'
      : 'https://schema.org/OfflineEventAttendanceMode',
    location: online
      ? { '@type': 'VirtualLocation', url }
      : {
          '@type': 'Place',
          name: event.location ?? 'MyVow',
          address: event.location ?? undefined,
        },
    organizer: organizationRef(),
    maximumAttendeeCapacity: event.capacity ?? undefined,
    image: event.featuredImage
      ? [
          event.featuredImage.startsWith('http')
            ? event.featuredImage
            : companyUrl(event.featuredImage),
        ]
      : undefined,
  }

  // Only a free event gets an offer. A paid event's prices live in
  // `ticketTiers`, a JSON blob of several tiers -- picking one to advertise as
  // "the" price would be a guess, and a wrong price in a search result is
  // worse than no price at all.
  if (event.isFree) {
    node.offers = {
      '@type': 'Offer',
      url,
      price: '0',
      priceCurrency: 'USD',
      availability: event.registrationClosed
        ? 'https://schema.org/SoldOut'
        : 'https://schema.org/InStock',
    }
  }

  return (
    <>
      <JsonLd
        data={jsonLdGraph(
          node,
          breadcrumbJsonLd([
            { name: 'Events', path: '/events' },
            { name: event.title, path: `/events/${event.slug}` },
          ]),
        )}
        nonce={nonce}
      />
      {children}
    </>
  )
}

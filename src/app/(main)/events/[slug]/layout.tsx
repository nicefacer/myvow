import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { prisma } from '@/lib/prisma'
import { companyUrl } from '@/lib/company'
import { JsonLd } from '@/components/seo/JsonLd'
import { isOnline } from '@/lib/events-directory'
import { breadcrumbJsonLd, jsonLdGraph, organizationRef, pageMetadata } from '@/lib/seo'

/**
 * Head and structured data for one event page.
 *
 * Same situation as the product layout next door: the page is a client
 * component that fetches the event from /api/events in the browser, so a
 * crawler with JavaScript off reads the word "Loading..." and leaves. The
 * title, description, canonical and the Event node here are server-rendered
 * from the database so the facts survive that.
 *
 * The Event node is worth more than most. An event result in Google carries
 * the date, the location and whether it is online directly in the listing,
 * and those listings are what a search for "marriage retreat" surfaces. Google
 * requires `name`, `startDate` and `location`, so an event missing a start
 * date emits no node at all rather than an invalid one.
 */

type Params = { params: Promise<{ slug: string }> }

const INDEXABLE_STATUSES = ['PUBLISHED', 'REGISTRATION_OPEN', 'REGISTRATION_CLOSED', 'ONGOING']

async function loadEvent(slug: string) {
  if (!/^[a-z0-9-]{1,160}$/.test(slug)) return null

  return prisma.event
    .findUnique({
      where: { slug },
      select: {
        title: true,
        slug: true,
        description: true,
        eventType: true,
        category: true,
        startDate: true,
        endDate: true,
        timezone: true,
        location: true,
        isFree: true,
        featuredImage: true,
        status: true,
      },
    })
    .catch(() => null)
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params
  const event = await loadEvent(slug)

  if (!event) {
    return { title: 'Event not found · MyVow', robots: { index: false, follow: true } }
  }

  // A cancelled or completed event keeps its page -- people arrive on it from
  // old links, and a 404 there is unhelpful -- but it has no business ranking.
  const indexable = INDEXABLE_STATUSES.includes(event.status)
  const when = event.startDate.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })

  return pageMetadata({
    title: event.title,
    description: `${when} — ${(event.description ?? '').replace(/\s+/g, ' ').trim()}`.slice(0, 300),
    path: `/events/${event.slug}`,
    keywords: event.category ? [event.category] : undefined,
    image: event.featuredImage ?? undefined,
    noindex: !indexable,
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
    loadEvent(slug),
    headers().then((h) => h.get('x-nonce') ?? undefined),
  ])

  if (!event || !event.startDate) return <>{children}</>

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
    // Google distinguishes the two, and gets the listing wrong if we do.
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
    image: event.featuredImage
      ? [
          event.featuredImage.startsWith('http')
            ? event.featuredImage
            : companyUrl(event.featuredImage),
        ]
      : undefined,
  }

  // Only a free event gets an offer here. A paid event's price lives in
  // `ticketTiers`, which is a JSON blob of several tiers -- picking one of
  // them to advertise as "the" price would be a guess, and a wrong price in a
  // search result is worse than no price.
  if (event.isFree) {
    node.offers = {
      '@type': 'Offer',
      url,
      price: '0',
      priceCurrency: 'USD',
      availability: 'https://schema.org/InStock',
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

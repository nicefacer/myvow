/**
 * One event, read on the server, by its slug.
 *
 * Two bugs made this necessary, and the slug one is the bad one.
 *
 * THE OLD PAGE SHOWED THE WRONG EVENT. It fetched `/api/events?slug=<slug>`
 * from the browser and took `data.events[0]`. That handler has no `slug`
 * parameter -- it filters on `status`, `type` and `upcoming` and nothing else
 * -- so the unknown parameter was ignored and it returned the first page of
 * ALL published events, soonest first. Every /events/<anything> URL therefore
 * rendered the same event: whichever one starts next. The URL was decoration.
 * Looking it up by slug here is the fix.
 *
 * THE OLD PAGE READ FIELDS THAT DO NOT EXIST. It printed `event.type` (the
 * column is `eventType`), and gated its "Join Online" link on
 * `event.isVirtual && event.virtualLink` -- neither of which is on the Event
 * model, so the badge rendered empty and the link never appeared at all.
 * Whether an event is online is derived from `isOnline` instead, the same
 * helper the events roll uses.
 *
 * It also widens which events resolve. The API returns `status: 'PUBLISHED'`
 * only, so an event moved to REGISTRATION_OPEN or ONGOING -- both of which
 * mean it is more live, not less -- vanished from its own page.
 *
 * The sample fallback mirrors the events roll: when nothing is published that
 * page lists `SAMPLE_EVENTS`, and those links have to lead somewhere.
 */
import { prisma } from '@/lib/prisma'
import { sampleEventBySlug, type EventType } from '@/lib/events-directory'

/** Statuses whose event has a real, indexable page. */
export const LIVE_EVENT_STATUSES = [
  'PUBLISHED',
  'REGISTRATION_OPEN',
  'REGISTRATION_CLOSED',
  'ONGOING',
] as const

/** An event as a server-rendered page wants it. */
export interface PublicEvent {
  id: string
  title: string
  slug: string
  description: string
  eventType: EventType
  category: string
  startDate: Date
  endDate: Date | null
  location: string | null
  capacity: number | null
  registeredCount: number
  isFree: boolean
  featuredImage: string | null
  status: string
  /** True for a status whose page belongs in the index. */
  indexable: boolean
  /** True when this came from the sample library rather than the database. */
  isSample: boolean
  /**
   * Registration is no longer open: the window has closed, the status says so,
   * or the event has already ended. The old page offered "Register Now" on
   * every event including ones that had finished.
   */
  registrationClosed: boolean
  /** Capacity reached. Null capacity means uncapped, so never full. */
  full: boolean
}

/**
 * Statuses POST /api/events/[id]/register will actually accept.
 *
 * Deliberately narrower than LIVE_EVENT_STATUSES: an ONGOING or
 * REGISTRATION_CLOSED event still has a page worth indexing, but that endpoint
 * answers 409 for it. The button has to agree with the endpoint, or it offers
 * people an action that fails.
 */
const REGISTRABLE_STATUSES = new Set(['PUBLISHED', 'REGISTRATION_OPEN'])

/** Whether registration can still be taken for this event. */
function closed(args: {
  status: string
  registrationClose: Date | null
  endDate: Date | null
  startDate: Date
  now: Date
}): boolean {
  if (!REGISTRABLE_STATUSES.has(args.status)) return true
  if (args.registrationClose && args.registrationClose < args.now) return true
  // An event that has already finished cannot be registered for, whatever its
  // status column still says.
  return (args.endDate ?? args.startDate) < args.now
}

function fromSample(slug: string, now: Date): PublicEvent | null {
  const sample = sampleEventBySlug(slug)
  if (!sample) return null

  const startDate = new Date(sample.startDate)
  const endDate = sample.endDate ? new Date(sample.endDate) : null

  return {
    id: sample.id,
    title: sample.title,
    slug: sample.slug,
    description: sample.description,
    eventType: sample.eventType,
    category: sample.category,
    startDate,
    endDate,
    location: sample.location,
    capacity: sample.capacity,
    registeredCount: sample._count.registrations,
    isFree: sample.isFree,
    featuredImage: null,
    status: sample.status,
    indexable: true,
    isSample: true,
    registrationClosed: closed({
      status: sample.status,
      registrationClose: null,
      endDate,
      startDate,
      now,
    }),
    full: sample.capacity !== null && sample._count.registrations >= sample.capacity,
  }
}

/**
 * The event behind `slug`, or null.
 *
 * A past or cancelled event still resolves -- people arrive on those URLs from
 * old links and an abrupt 404 is unhelpful -- but `indexable` is false for it,
 * so the page can keep itself out of search without disappearing.
 */
export async function publicEventBySlug(
  slug: string,
  now: Date = new Date(),
): Promise<PublicEvent | null> {
  if (!/^[a-z0-9-]{1,160}$/i.test(slug)) return null

  const row = await prisma.event
    .findUnique({
      where: { slug },
      select: {
        id: true,
        title: true,
        slug: true,
        description: true,
        eventType: true,
        category: true,
        startDate: true,
        endDate: true,
        location: true,
        capacity: true,
        registeredCount: true,
        isFree: true,
        featuredImage: true,
        status: true,
        registrationClose: true,
        _count: { select: { registrations: true } },
      },
    })
    .catch(() => null)

  // No row, or no database at all: the sample library still owns these slugs,
  // and the events roll is linking to them whenever the table is empty.
  if (!row) return fromSample(slug, now)

  // A draft or an event still awaiting approval has no public page.
  if (row.status === 'DRAFT' || row.status === 'PENDING_APPROVAL') return null

  return {
    id: row.id,
    title: row.title,
    slug: row.slug,
    description: row.description ?? '',
    eventType: row.eventType as EventType,
    category: row.category ?? '',
    startDate: row.startDate,
    endDate: row.endDate ?? null,
    location: row.location ?? null,
    capacity: row.capacity ?? null,
    // The counter column can lag; the relation count is what is true now.
    registeredCount: row._count?.registrations ?? row.registeredCount ?? 0,
    isFree: row.isFree,
    featuredImage: row.featuredImage ?? null,
    status: row.status,
    indexable: (LIVE_EVENT_STATUSES as readonly string[]).includes(row.status),
    isSample: false,
    registrationClosed: closed({
      status: row.status,
      registrationClose: row.registrationClose ?? null,
      endDate: row.endDate ?? null,
      startDate: row.startDate,
      now,
    }),
    full:
      row.capacity !== null && (row._count?.registrations ?? 0) >= row.capacity,
  }
}

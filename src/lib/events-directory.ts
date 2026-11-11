/**
 * Sample events.
 *
 * The Event model is real and /api/events reads it — this module only supplies
 * stand-in data so the events page and the homepage section are not empty
 * before the table has been seeded. Real events always take precedence: the
 * fallback is used only when the query returns none.
 *
 * Field names and `eventType` values mirror prisma/schema.prisma exactly, so
 * swapping a sample for a real row needs no translation.
 *
 * Dates are offsets from today, so the samples never drift into the past and
 * stop showing as upcoming.
 */

export type EventType =
  | 'WORKSHOP'
  | 'SEMINAR'
  | 'CONFERENCE'
  | 'RETREAT'
  | 'WEBINAR'
  | 'COMMUNITY_EVENT'

export interface DisplayEvent {
  id: string
  title: string
  slug: string
  description: string
  eventType: EventType
  category: string
  startDate: string
  endDate: string
  location: string | null
  capacity: number | null
  isFree: boolean
  status: string
  _count: { registrations: number; volunteers: number }
}

/** Days from now, at a given local hour. */
function daysFromNow(days: number, hour = 10, minute = 0): string {
  const date = new Date()
  date.setDate(date.getDate() + days)
  date.setHours(hour, minute, 0, 0)
  return date.toISOString()
}

/** A webinar, or a location that reads as online. */
export function isOnline(event: { eventType: EventType; location: string | null }): boolean {
  return event.eventType === 'WEBINAR' || /online|virtual|zoom/i.test(event.location ?? '')
}

export const SAMPLE_EVENTS: DisplayEvent[] = [
  {
    id: 'sample-1',
    title: 'Rebuilding Trust: A Practical Workshop',
    slug: 'rebuilding-trust-workshop',
    description:
      'A hands-on session on what repair actually looks like after trust has been broken — the conversations, the boundaries, and the pace that makes it hold.',
    eventType: 'WORKSHOP',
    category: 'Restoration',
    startDate: daysFromNow(6, 10, 0),
    endDate: daysFromNow(6, 13, 0),
    location: 'Grace Hall, Atlanta, GA',
    capacity: 40,
    isFree: false,
    status: 'PUBLISHED',
    _count: { registrations: 27, volunteers: 4 },
  },
  {
    id: 'sample-2',
    title: 'Wednesday Evening Prayer & Worship',
    slug: 'wednesday-evening-prayer',
    description:
      'A quiet midweek gathering for worship and intercession. Come as you are; stay as long as you need.',
    eventType: 'COMMUNITY_EVENT',
    category: 'Worship',
    startDate: daysFromNow(9, 19, 0),
    endDate: daysFromNow(9, 20, 30),
    location: 'Online',
    capacity: 200,
    isFree: true,
    status: 'PUBLISHED',
    _count: { registrations: 88, volunteers: 6 },
  },
  {
    id: 'sample-3',
    title: 'Communication That Does Not Escalate',
    slug: 'communication-webinar',
    description:
      'Four practical tools for staying in a hard conversation without it turning into a fight. Bring a notebook.',
    eventType: 'WEBINAR',
    category: 'Communication',
    startDate: daysFromNow(14, 18, 30),
    endDate: daysFromNow(14, 20, 30),
    location: 'Online',
    capacity: 120,
    isFree: true,
    status: 'PUBLISHED',
    _count: { registrations: 63, volunteers: 2 },
  },
  {
    id: 'sample-4',
    title: 'Couples Restoration Retreat',
    slug: 'couples-restoration-retreat',
    description:
      'A guided weekend away for couples in the middle of something hard. Small groups, trained facilitators, and a lot of unhurried space.',
    eventType: 'RETREAT',
    category: 'Restoration',
    startDate: daysFromNow(28, 16, 0),
    endDate: daysFromNow(30, 14, 0),
    location: 'Blue Ridge Retreat Centre, GA',
    capacity: 24,
    isFree: false,
    status: 'PUBLISHED',
    _count: { registrations: 19, volunteers: 8 },
  },
  {
    id: 'sample-5',
    title: 'The Covenant Conference 2026',
    slug: 'covenant-conference-2026',
    description:
      'Two days of teaching on marriage, restoration and the WORD, with counsellors, pastors and couples from across the network.',
    eventType: 'CONFERENCE',
    category: 'Teaching',
    startDate: daysFromNow(45, 9, 0),
    endDate: daysFromNow(46, 17, 0),
    location: 'Convention Centre, Atlanta, GA',
    capacity: 500,
    isFree: false,
    status: 'PUBLISHED',
    _count: { registrations: 214, volunteers: 22 },
  },
  {
    id: 'sample-6',
    title: 'Sisters Circle: Monthly Community Night',
    slug: 'sisters-circle-community-night',
    description:
      'An informal evening for women walking through restoration — no teaching, no agenda, just company and prayer.',
    eventType: 'COMMUNITY_EVENT',
    category: 'Community',
    startDate: daysFromNow(21, 18, 0),
    endDate: daysFromNow(21, 20, 0),
    location: 'Online',
    capacity: 60,
    isFree: true,
    status: 'PUBLISHED',
    _count: { registrations: 41, volunteers: 3 },
  },
  {
    id: 'sample-7',
    title: 'Boundaries Without Walls',
    slug: 'boundaries-seminar',
    description:
      'A seminar on holding a boundary that protects the marriage rather than punishing the spouse — and how to tell the difference.',
    eventType: 'SEMINAR',
    category: 'Restoration',
    startDate: daysFromNow(35, 11, 0),
    endDate: daysFromNow(35, 15, 0),
    location: 'Grace Hall, Atlanta, GA',
    capacity: 80,
    isFree: false,
    status: 'PUBLISHED',
    _count: { registrations: 34, volunteers: 5 },
  },
]

/** Soonest first — what both the events page and the homepage want. */
export function sampleEventsByDate(): DisplayEvent[] {
  return [...SAMPLE_EVENTS].sort(
    (a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime()
  )
}

/** One sample event by slug, for the detail page's fallback. */
export function sampleEventBySlug(slug: string): DisplayEvent | null {
  return SAMPLE_EVENTS.find((event) => event.slug === slug) ?? null
}

/**
 * Badge colours per event type. Keys match the EventType enum.
 *
 * Here rather than in the events page because the detail page needs the same
 * map, and a second copy would be a second thing to update when a type is
 * added — the sort of drift that ends with one surface showing an unstyled
 * badge.
 */
export const EVENT_TYPE_COLORS: Record<string, string> = {
  WORKSHOP: 'bg-rose-200 text-plum-900',
  SEMINAR: 'bg-plum-100 text-plum-800',
  CONFERENCE: 'bg-rose-100 text-rose-700',
  RETREAT: 'bg-leaf-100 text-leaf-700',
  WEBINAR: 'bg-mv-mist text-mv-plum',
  COMMUNITY_EVENT: 'bg-plum-100 text-plum-700',
}

/** `COMMUNITY_EVENT` -> `Community Event`, for anything shown to a reader. */
export function eventTypeLabel(type: string): string {
  if (type === 'All') return 'All'
  return type
    .split('_')
    .map((word) => word.charAt(0) + word.slice(1).toLowerCase())
    .join(' ')
}

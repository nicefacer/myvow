/**
 * Notification categories and their default channel preferences.
 *
 * Pure module: safe to import from client and server code. In-app delivery is
 * always on and is not represented here; only the optional channels (email,
 * push) are configurable per category.
 *
 * A category is a ROUTING bucket, not an event. The events themselves live in
 * ./events.ts, each naming the category it travels under. The split matters
 * because preferences are per category: a coach who turns off `forum` email
 * must not thereby lose booking email, which is exactly what happened while
 * bookings were being sent as `group`.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
export const CATEGORIES = [
  'group',
  'community',
  'friends',
  'chat',
  'courses',
  'billing',
  'announcements',
  // Slice 23. Bookings and schedule are separate buckets on purpose: a coach
  // who wants an email the moment a client requests a slot does not
  // necessarily want one every time an appointment she booked herself moves.
  'bookings',
  'schedule',
  'store',
  'earnings',
  'forum',
  'testimonials',
  'moderation',
  'support',
] as const

export type NotificationCategory = (typeof CATEGORIES)[number]

export interface ChannelPrefs {
  email: boolean
  push: boolean
}

/**
 * Used when a user has no NotificationPreference row for a category. Push is
 * off everywhere until the person subscribes a device and opts in.
 *
 * The email defaults encode one judgement, applied consistently: money and
 * commitments default ON, because missing them costs the person something
 * outside the app; ambient social activity defaults OFF, because a mailbox
 * that fills up gets muted wholesale and takes the important mail with it.
 */
export const DEFAULT_PREFS: Record<NotificationCategory, ChannelPrefs> = {
  group: { email: true, push: false },
  community: { email: false, push: false },
  friends: { email: false, push: false },
  chat: { email: false, push: false },
  courses: { email: false, push: false },
  billing: { email: true, push: false },
  announcements: { email: true, push: false },
  // Commitments and money.
  bookings: { email: true, push: false },
  schedule: { email: true, push: false },
  store: { email: true, push: false },
  earnings: { email: true, push: false },
  moderation: { email: true, push: false },
  support: { email: true, push: false },
  // Ambient activity.
  forum: { email: false, push: false },
  testimonials: { email: false, push: false },
}

export function isValidCategory(s: unknown): s is NotificationCategory {
  return typeof s === 'string' && (CATEGORIES as readonly string[]).includes(s)
}

/**
 * A reader's label for a category. Used by the preferences UI and the bell, so
 * a new category cannot ship as a raw enum string in front of a person.
 */
export const CATEGORY_LABELS: Record<NotificationCategory, string> = {
  group: 'Groups',
  community: 'Community',
  friends: 'Friends',
  chat: 'Chat messages',
  courses: 'Courses',
  billing: 'Billing',
  announcements: 'Announcements',
  bookings: 'Bookings',
  schedule: 'Schedule',
  store: 'Store and orders',
  earnings: 'Earnings',
  forum: 'My Forum',
  testimonials: 'Testimonials',
  moderation: 'Moderation',
  support: 'Support',
}

/**
 * Notification categories and their default channel preferences.
 *
 * Pure module: safe to import from client and server code. In-app delivery is
 * always on and is not represented here; only the optional channels (email,
 * push) are configurable per category.
 *
 * Slice 25b added the business categories a coach (and the staff who run the
 * platform) need to follow what is happening on their store: bookings, sales,
 * reviews, approvals of things they submitted, and the admin work queues.
 * Booking notices used to be filed under `group`, which made them impossible
 * to switch on or off on their own.
 *
 * A category is a ROUTING bucket, not an event: the events themselves are
 * inventoried in ./events.ts, each naming the category it travels under.
 *
 * Slice 23 split the three buckets that were doing two jobs each -- their own
 * labels admitted it, reading "Community / Forum" and "Sales & earnings". One
 * switch for two jobs is the same bug `bookings` was carved out of `group` to
 * fix: whoever turns the switch off to stop the half they do not want loses
 * the half they do.
 *
 *   community -> community + forum    the global feed, and a coach's own forum.
 *                                     For a coach these are two separate pages.
 *   sales     -> store + earnings     an order waiting to be delivered, and
 *                                     money that has landed.
 *   bookings  -> bookings + schedule  a client asking for a slot, and an
 *                                     appointment already agreed moving.
 *
 * `support` is also its own bucket rather than part of `admin`, because a
 * member needs the reply to their own ticket and never sees admin queues.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
export const CATEGORIES = [
  'group',
  'community',
  'forum',
  'friends',
  'chat',
  'courses',
  'billing',
  'announcements',
  'bookings',
  'schedule',
  'store',
  'earnings',
  'reviews',
  'approvals',
  'support',
  'admin',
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
 * Email defaults ON only where missing the notice costs the person something:
 * a booking they must answer, money they earned or are owed, a decision on
 * something they submitted, or work waiting in an admin queue.
 */
export const DEFAULT_PREFS: Record<NotificationCategory, ChannelPrefs> = {
  // Commitments, money and decisions: missing one costs the person something
  // outside the app.
  group: { email: true, push: false },
  billing: { email: true, push: false },
  announcements: { email: true, push: false },
  bookings: { email: true, push: false },
  schedule: { email: true, push: false },
  store: { email: true, push: false },
  earnings: { email: true, push: false },
  approvals: { email: true, push: false },
  support: { email: true, push: false },
  admin: { email: true, push: false },
  // Ambient activity: a mailbox that fills up gets muted wholesale, and takes
  // the important mail with it.
  community: { email: false, push: false },
  forum: { email: false, push: false },
  friends: { email: false, push: false },
  chat: { email: false, push: false },
  courses: { email: false, push: false },
  reviews: { email: false, push: false },
}

/**
 * Categories that were renamed or split, mapped to what replaced them.
 *
 * A person's stored NotificationPreference row still carries the old name.
 * Dropping the name would not just orphan the row, it would silently reverse
 * their choice: someone who turned `sales` email OFF would have it back ON,
 * because `store` defaults to on. notify() reads the current name first and
 * falls back to the retired one, so the choice holds until they set it again.
 */
export const RETIRED_CATEGORIES: Readonly<Record<string, NotificationCategory>> = {
  sales: 'store',
}

/**
 * Retired names whose stored rows still answer for `category`, so a caller can
 * ask for every row that might hold this person's preference in one query.
 */
export function retiredNamesFor(category: NotificationCategory): string[] {
  return Object.keys(RETIRED_CATEGORIES).filter((name) => RETIRED_CATEGORIES[name] === category)
}

export function isValidCategory(s: unknown): s is NotificationCategory {
  return typeof s === 'string' && (CATEGORIES as readonly string[]).includes(s)
}

/**
 * How much a notification asks of the reader.
 *
 * - INFO: something happened; nothing to do.
 * - ACTION: something waits on this person (a booking request to answer, an
 *   order to deliver, a submission to review). Surfaced as an alert until read.
 * - URGENT: time-critical or safety-relevant. Surfaced as an alert and never
 *   collapsed into a summary.
 */
export const SEVERITIES = ['INFO', 'ACTION', 'URGENT'] as const
export type NotificationSeverity = (typeof SEVERITIES)[number]

export function isValidSeverity(s: unknown): s is NotificationSeverity {
  return typeof s === 'string' && (SEVERITIES as readonly string[]).includes(s)
}

/** Severities that count as an alert: shown in the bell's alert count and the dashboard strip. */
export const ALERT_SEVERITIES: readonly NotificationSeverity[] = ['ACTION', 'URGENT']

const SELLER_ROLES = ['COACH', 'VOLUNTEER', 'STAFF', 'ADMIN', 'SUPER_ADMIN']
const STAFF_ROLES = ['STAFF', 'ADMIN', 'SUPER_ADMIN']

/**
 * The categories worth showing a role in the preferences matrix. A member is
 * never sent `sales` or `admin` notices, so offering switches for them is
 * noise. Unknown or missing roles see the member set (fail toward fewer).
 *
 * This only shapes the settings UI; notify() still delivers any category to
 * anyone it is addressed to, so a role change never silently drops notices.
 */
export function categoriesForRole(role: string | null | undefined): NotificationCategory[] {
  const r = role ?? ''
  return CATEGORIES.filter((c) => {
    // Only a seller is paid, so only a seller is offered the earnings switch.
    // `store` stays on for everyone: a member who buys a digital product gets
    // the order notices for it.
    if (c === 'earnings') return SELLER_ROLES.includes(r)
    if (c === 'admin') return STAFF_ROLES.includes(r)
    // `forum` stays on for everyone: a member who comments in a coach's forum
    // is told when someone replies, so they need the switch for it.
    return true
  })
}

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
 */
export const CATEGORIES = [
  'group',
  'community',
  'friends',
  'chat',
  'courses',
  'billing',
  'announcements',
  'bookings',
  'sales',
  'reviews',
  'approvals',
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
  group: { email: true, push: false },
  community: { email: false, push: false },
  friends: { email: false, push: false },
  chat: { email: false, push: false },
  courses: { email: false, push: false },
  billing: { email: true, push: false },
  announcements: { email: true, push: false },
  bookings: { email: true, push: false },
  sales: { email: true, push: false },
  reviews: { email: false, push: false },
  approvals: { email: true, push: false },
  admin: { email: true, push: false },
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
    if (c === 'sales') return SELLER_ROLES.includes(r)
    if (c === 'admin') return STAFF_ROLES.includes(r)
    return true
  })
}

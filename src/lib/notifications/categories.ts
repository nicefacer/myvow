/**
 * Notification categories and their default channel preferences.
 *
 * Pure module: safe to import from client and server code. In-app delivery is
 * always on and is not represented here; only the optional channels (email,
 * push) are configurable per category.
 */
export const CATEGORIES = [
  'group',
  'community',
  'friends',
  'chat',
  'courses',
  'billing',
  'announcements',
] as const

export type NotificationCategory = (typeof CATEGORIES)[number]

export interface ChannelPrefs {
  email: boolean
  push: boolean
}

/**
 * Used when a user has no NotificationPreference row for a category. Push is
 * off everywhere until the person subscribes a device and opts in.
 */
export const DEFAULT_PREFS: Record<NotificationCategory, ChannelPrefs> = {
  group: { email: true, push: false },
  community: { email: false, push: false },
  friends: { email: false, push: false },
  chat: { email: false, push: false },
  courses: { email: false, push: false },
  billing: { email: true, push: false },
  announcements: { email: true, push: false },
}

export function isValidCategory(s: unknown): s is NotificationCategory {
  return typeof s === 'string' && (CATEGORIES as readonly string[]).includes(s)
}

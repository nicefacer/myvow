/**
 * Display helpers shared by the bell, the notification centre and the alert
 * strip (Slice 25b). Pure: no React, no fetch.
 */
import type { NotificationCategory, NotificationSeverity } from '@/lib/notifications/categories'

export interface NotificationItem {
  id: string
  category: string
  severity: NotificationSeverity | string
  title: string
  message: string
  link: string | null
  isRead: boolean
  createdAt: string
}

export const CATEGORY_LABELS: Record<NotificationCategory, string> = {
  group: 'Groups',
  community: 'Community',
  forum: 'My Forum',
  friends: 'Friends',
  chat: 'Chat messages',
  courses: 'Courses',
  billing: 'Billing',
  announcements: 'Announcements',
  bookings: 'Bookings',
  schedule: 'Schedule',
  store: 'Store and orders',
  earnings: 'Earnings',
  reviews: 'Reviews and testimonials',
  approvals: 'Approvals',
  support: 'Support',
  admin: 'Admin queues',
}

export function categoryLabel(category: string): string {
  return (CATEGORY_LABELS as Record<string, string>)[category] ?? 'General'
}

export function isAlert(n: Pick<NotificationItem, 'severity'>): boolean {
  return n.severity === 'ACTION' || n.severity === 'URGENT'
}

/** "just now", "5 min ago", "3 h ago", "2 d ago", then a date. Deterministic given `now`. */
export function timeAgo(iso: string, now: Date = new Date()): string {
  const then = new Date(iso)
  const seconds = Math.floor((now.getTime() - then.getTime()) / 1000)
  if (!Number.isFinite(seconds)) return ''
  if (seconds < 60) return 'just now'
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days} d ago`
  return then.toISOString().slice(0, 10)
}

/**
 * Only same-site links are followed from a notification. Anything else (an
 * absolute URL, a protocol-relative "//host", a javascript: scheme) is dropped,
 * so a notice can never become an off-site redirect.
 */
export function safeNotificationHref(link: string | null | undefined): string | null {
  if (!link) return null
  if (!link.startsWith('/') || link.startsWith('//') || link.startsWith('/\\')) return null
  return link
}

/**
 * Where a notification should send its reader, per role.
 *
 * A notification about a booking means "My Schedule" to a coach but "My
 * Coaches" to the client who booked, and every role reads its notices inside
 * its own dashboard rather than on a page outside it. This table is the single
 * place that knows those addresses, so producers name an AREA and never
 * hard-code a dashboard path.
 *
 * A role with no page for an area is left out on purpose rather than pointed
 * somewhere approximate: dashboardLink() then sends it to that role's own
 * notification centre. COACH and ADMIN have no support page yet -- add the row
 * here when one is built.
 *
 * Pure module: no database or session access.
 */

export type DashboardRole = 'MEMBER' | 'VOLUNTEER' | 'COACH' | 'STAFF' | 'ADMIN'

/** Collapse the stored role onto the dashboard that role signs in to. */
export function dashboardRoleFor(role: string | null | undefined): DashboardRole {
  switch (role) {
    case 'COACH':
      return 'COACH'
    case 'VOLUNTEER':
      return 'VOLUNTEER'
    case 'STAFF':
      return 'STAFF'
    case 'ADMIN':
    case 'SUPER_ADMIN':
      return 'ADMIN'
    default:
      return 'MEMBER'
  }
}

const HOME: Record<DashboardRole, string> = {
  MEMBER: '/client/dashboard',
  VOLUNTEER: '/ambassador/dashboard',
  COACH: '/coach/provider-dashboard',
  STAFF: '/staff/dashboard',
  ADMIN: '/admin',
}

export function dashboardHome(role: string | null | undefined): string {
  return HOME[dashboardRoleFor(role)]
}

/** The in-dashboard notification centre for a role. */
export function notificationsHref(role: string | null | undefined): string {
  return `${dashboardHome(role)}/notifications`
}

export type LinkArea =
  | 'notifications'
  | 'schedule'
  | 'bookings'
  | 'messages'
  | 'forum'
  | 'community'
  | 'groups'
  | 'earnings'
  | 'courses'
  | 'services'
  | 'programs'
  | 'events'
  | 'shop'
  | 'orders'
  | 'testimonials'
  | 'support'
  | 'settings'
  | 'promotions'
  | 'boosting'

/**
 * Per-role address for an area, or null when that role has no such page (the
 * caller then falls back to the role's notification centre).
 */
const AREAS: Record<DashboardRole, Partial<Record<LinkArea, string>>> = {
  COACH: {
    schedule: '/coach/provider-dashboard/schedule',
    bookings: '/coach/provider-dashboard/bookings',
    messages: '/coach/provider-dashboard/messages',
    // `forum` is the coach's OWN forum; `community` is the global feed. Two
    // pages, which is why the notification categories are two buckets too.
    forum: '/coach/provider-dashboard/community',
    community: '/coach/provider-dashboard/global-community',
    groups: '/coach/provider-dashboard/group-oversight',
    orders: '/coach/provider-dashboard/shop',
    testimonials: '/coach/provider-dashboard/testimonials',
    earnings: '/coach/provider-dashboard/earnings',
    courses: '/coach/provider-dashboard/courses',
    services: '/coach/provider-dashboard/pricing',
    programs: '/coach/provider-dashboard/programs',
    events: '/coach/provider-dashboard/events',
    shop: '/coach/provider-dashboard/shop',
    settings: '/coach/provider-dashboard/settings',
    promotions: '/coach/provider-dashboard/settings',
    boosting: '/coach/provider-dashboard/settings',
  },
  MEMBER: {
    schedule: '/client/dashboard/my-coaches',
    bookings: '/client/dashboard/my-coaches',
    forum: '/client/dashboard/coach-forums',
    community: '/client/dashboard/community',
    groups: '/client/dashboard/groups',
    orders: '/client/dashboard/service-orders',
    testimonials: '/client/dashboard/testimonials',
    support: '/client/dashboard/support',
    messages: '/client/dashboard/friends',
    programs: '/client/dashboard/programs',
    events: '/client/dashboard/events',
    shop: '/client/dashboard/shop',
    settings: '/client/dashboard/settings',
    promotions: '/client/dashboard/settings',
    boosting: '/client/dashboard/settings',
  },
  VOLUNTEER: {
    community: '/ambassador/dashboard/community',
    groups: '/ambassador/dashboard/groups',
    testimonials: '/ambassador/dashboard/testimonials',
    support: '/ambassador/dashboard/support',
    messages: '/ambassador/dashboard/friends',
    programs: '/ambassador/dashboard/programs',
    events: '/ambassador/dashboard/events',
    shop: '/ambassador/dashboard/shop',
    settings: '/ambassador/dashboard/settings',
    promotions: '/ambassador/dashboard/settings',
    boosting: '/ambassador/dashboard/settings',
  },
  STAFF: {
    community: '/staff/dashboard/community',
    groups: '/staff/dashboard/groups',
    testimonials: '/staff/dashboard/testimonials',
    support: '/staff/dashboard/support',
    messages: '/staff/dashboard/friends',
    programs: '/staff/dashboard/programs',
    events: '/staff/dashboard/events',
    shop: '/staff/dashboard/shop',
    settings: '/staff/dashboard/settings',
    promotions: '/staff/dashboard/settings',
    boosting: '/staff/dashboard/settings',
  },
  ADMIN: {
    bookings: '/admin/bookings',
    community: '/admin/community',
    groups: '/admin/group-oversight',
    orders: '/admin/orders',
    promotions: '/admin/promotions',
    // /admin/boosting does not exist; the admin boosting surface is the
    // pricing editor. A platform role may boost its own content (see
    // lib/boost/ownership.ts), so this link is one an admin really follows.
    boosting: '/admin/boost-pricing',
    courses: '/admin/course-reviews',
    events: '/admin/events',
    settings: '/admin/settings',
  },
}

export function dashboardLink(role: string | null | undefined, area: LinkArea): string {
  if (area === 'notifications') return notificationsHref(role)
  return AREAS[dashboardRoleFor(role)][area] ?? notificationsHref(role)
}

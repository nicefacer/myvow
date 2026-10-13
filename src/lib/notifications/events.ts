/**
 * The alert catalogue: every notification this platform can raise.
 *
 * `notify()` is the mechanism and it was already built. This is the other
 * half -- the inventory of what can actually be said, who can receive it, and
 * where clicking it lands. Without it, "the coach is alerted about her store"
 * is a claim no one can check: alerts get added one call site at a time, each
 * picking a category by eye, and nobody can answer which role is told what.
 *
 * Pure and database-free, so the completeness questions are unit tests rather
 * than opinions: does every role have an alert set, does every event name a
 * real category, does every event deep-link somewhere.
 *
 * The link is a TEMPLATE, not a URL. A booking alert lands on the coach's
 * bookings page but on the client's coach hub, so the destination depends on
 * which audience is being told -- `linkFor` resolves that, and a role with no
 * entry gets the fallback rather than a dead link.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { NotificationCategory } from './categories'

/** The roles in prisma/schema.prisma's `Role` enum that can receive alerts. */
export const ALERT_ROLES = [
  'SUPER_ADMIN',
  'ADMIN',
  'STAFF',
  'COACH',
  'VOLUNTEER',
  'MEMBER',
] as const

export type AlertRole = (typeof ALERT_ROLES)[number]

export interface AlertDefinition {
  /** Stable key. Used in tests and logs; never shown to a person. */
  key: string
  category: NotificationCategory
  /** What this alert is for, in one line. Read by whoever adds the next one. */
  purpose: string
  /** Roles that can receive it. */
  audiences: readonly AlertRole[]
  /**
   * Where it lands, per audience. `default` covers any audience without its
   * own entry, so adding a role to `audiences` cannot produce a dead link.
   */
  links: { default: string } & Partial<Record<AlertRole, string>>
}

/**
 * Deep links used by more than one alert. Named here so a dashboard route
 * that moves is one edit rather than a grep.
 */
const COACH_BOOKINGS = '/coach/provider-dashboard/bookings'
const COACH_SCHEDULE = '/coach/provider-dashboard/schedule'
const COACH_EARNINGS = '/coach/provider-dashboard/earnings'
const COACH_MESSAGES = '/coach/provider-dashboard/messages'
const COACH_FORUM = '/coach/provider-dashboard/community'
const COACH_STORE = '/coach/provider-dashboard/settings/store'
const COACH_SHOP = '/coach/provider-dashboard/shop'
const CLIENT_COACHES = '/client/dashboard/my-coaches'
const ADMIN_BOOKINGS = '/admin/bookings'
const ADMIN_BOOSTING = '/admin/boosting'
const ADMIN_PROMOTIONS = '/admin/promotions'
const ADMIN_ORDERS = '/admin/orders'
const NOTIFICATIONS = '/notifications'

/**
 * Every alert, grouped by the part of the product that raises it.
 *
 * Ordering within a group follows the coach's own workflow -- register, set up
 * the store, receive a booking, deliver it, receive a testimonial, earn money
 * -- because that is the order in which someone reading this file is trying to
 * find out whether a step is covered.
 */
export const ALERTS: readonly AlertDefinition[] = [
  // --- Bookings ---------------------------------------------------------
  {
    key: 'booking.requested',
    category: 'bookings',
    purpose: 'A client requested one of the coach open service slots.',
    audiences: ['COACH'],
    links: { default: COACH_BOOKINGS },
  },
  {
    key: 'booking.confirmed',
    category: 'bookings',
    purpose: 'The coach confirmed a request; it is now a scheduled appointment.',
    audiences: ['COACH', 'MEMBER'],
    links: { default: CLIENT_COACHES, COACH: COACH_BOOKINGS },
  },
  {
    key: 'booking.declined',
    category: 'bookings',
    purpose: 'The coach could not confirm the requested time.',
    audiences: ['MEMBER'],
    links: { default: CLIENT_COACHES },
  },
  {
    key: 'booking.withdrawn',
    category: 'bookings',
    purpose: 'The client withdrew a pending request.',
    audiences: ['COACH'],
    links: { default: COACH_BOOKINGS },
  },
  {
    key: 'booking.reminder',
    category: 'bookings',
    purpose: 'A confirmed session starts soon.',
    audiences: ['COACH', 'MEMBER'],
    links: { default: CLIENT_COACHES, COACH: COACH_SCHEDULE },
  },
  {
    key: 'booking.completed',
    category: 'bookings',
    purpose: 'A session was marked delivered -- the point a testimonial can be asked for.',
    audiences: ['COACH', 'MEMBER'],
    links: { default: CLIENT_COACHES, COACH: COACH_BOOKINGS },
  },

  // --- Schedule ---------------------------------------------------------
  {
    key: 'schedule.appointment_created',
    category: 'schedule',
    purpose: 'An appointment was added to the coach calendar.',
    audiences: ['COACH', 'MEMBER'],
    links: { default: CLIENT_COACHES, COACH: COACH_SCHEDULE },
  },
  {
    key: 'schedule.appointment_cancelled',
    category: 'schedule',
    purpose: 'A scheduled appointment was cancelled.',
    audiences: ['COACH', 'MEMBER'],
    links: { default: CLIENT_COACHES, COACH: COACH_SCHEDULE },
  },

  // --- Messages ---------------------------------------------------------
  {
    key: 'chat.storefront_message',
    category: 'chat',
    purpose: 'A visitor sent a message through the storefront chatbox.',
    audiences: ['COACH'],
    links: { default: COACH_MESSAGES },
  },
  {
    key: 'chat.direct_message',
    category: 'chat',
    purpose: 'A direct message arrived.',
    audiences: ['COACH', 'MEMBER', 'VOLUNTEER', 'STAFF'],
    links: { default: NOTIFICATIONS, COACH: COACH_MESSAGES },
  },

  // --- My Forum ---------------------------------------------------------
  {
    key: 'forum.post_created',
    category: 'forum',
    purpose: 'A member posted in the coach own forum.',
    audiences: ['COACH'],
    links: { default: COACH_FORUM },
  },
  {
    key: 'forum.post_pending',
    category: 'forum',
    purpose: 'A post is waiting for the coach approval.',
    audiences: ['COACH'],
    links: { default: `${COACH_FORUM}?tab=pending` },
  },
  {
    key: 'forum.member_joined',
    category: 'forum',
    purpose: 'Someone joined the coach forum.',
    audiences: ['COACH'],
    links: { default: `${COACH_FORUM}?tab=members` },
  },
  {
    key: 'forum.comment_created',
    category: 'forum',
    purpose: 'Someone replied to a post the person authored.',
    audiences: ['COACH', 'MEMBER'],
    links: { default: NOTIFICATIONS, COACH: COACH_FORUM },
  },

  // --- Store, orders and products --------------------------------------
  {
    key: 'store.product_sold',
    category: 'store',
    purpose: 'A digital product sold in MyVow Shopping.',
    audiences: ['COACH', 'MEMBER'],
    links: { default: COACH_SHOP, COACH: COACH_SHOP },
  },
  {
    key: 'store.product_approved',
    category: 'store',
    purpose: 'An admin approved a submitted product; it is live on the shop.',
    audiences: ['COACH', 'MEMBER'],
    links: { default: COACH_SHOP },
  },
  {
    key: 'store.product_rejected',
    category: 'store',
    purpose: 'An admin rejected a submitted product, with a reason.',
    audiences: ['COACH', 'MEMBER'],
    links: { default: COACH_SHOP },
  },
  {
    key: 'store.order_placed',
    category: 'store',
    purpose: 'A new order needs fulfilment attention.',
    audiences: ['ADMIN', 'SUPER_ADMIN', 'STAFF'],
    links: { default: ADMIN_ORDERS },
  },
  {
    key: 'store.review_received',
    category: 'store',
    purpose: 'A buyer reviewed a product.',
    audiences: ['COACH', 'MEMBER'],
    links: { default: COACH_SHOP },
  },

  // --- Listings: programs and events ------------------------------------
  {
    key: 'listing.submitted',
    category: 'moderation',
    purpose: 'A member submitted a program or event for review.',
    audiences: ['ADMIN', 'SUPER_ADMIN'],
    links: { default: ADMIN_PROMOTIONS },
  },
  {
    key: 'listing.approved',
    category: 'store',
    purpose: 'A submitted program or event was approved. Any fee now falls due.',
    audiences: ['COACH', 'MEMBER'],
    links: { default: '/coach/provider-dashboard/programs' },
  },
  {
    key: 'listing.changes_requested',
    category: 'store',
    purpose: 'An admin asked for edits before a listing can go live.',
    audiences: ['COACH', 'MEMBER'],
    links: { default: '/coach/provider-dashboard/programs' },
  },
  {
    key: 'listing.rejected',
    category: 'store',
    purpose: 'A submitted listing was rejected, with a reason. Nothing was charged.',
    audiences: ['COACH', 'MEMBER'],
    links: { default: '/coach/provider-dashboard/programs' },
  },
  {
    key: 'listing.published',
    category: 'store',
    purpose: 'A listing is live on the public directory.',
    audiences: ['COACH', 'MEMBER'],
    links: { default: '/programs' },
  },

  // --- Boosting ---------------------------------------------------------
  {
    key: 'boost.activated',
    category: 'billing',
    purpose: 'A boost was paid for and is now running.',
    audiences: ['COACH', 'MEMBER', 'VOLUNTEER'],
    links: { default: NOTIFICATIONS },
  },
  {
    key: 'boost.expiring',
    category: 'billing',
    purpose: 'A running boost ends soon.',
    audiences: ['COACH', 'MEMBER', 'VOLUNTEER'],
    links: { default: NOTIFICATIONS },
  },
  {
    key: 'boost.expired',
    category: 'billing',
    purpose: 'A boost ended; the content is back to its normal placement.',
    audiences: ['COACH', 'MEMBER', 'VOLUNTEER'],
    links: { default: NOTIFICATIONS },
  },
  {
    key: 'boost.purchased_admin',
    category: 'moderation',
    purpose: 'A boost was purchased -- the admin revenue and placement signal.',
    audiences: ['ADMIN', 'SUPER_ADMIN'],
    links: { default: ADMIN_BOOSTING },
  },

  // --- Testimonials -----------------------------------------------------
  {
    key: 'testimonial.received',
    category: 'testimonials',
    purpose: 'A client left the coach a testimonial.',
    audiences: ['COACH'],
    links: { default: COACH_STORE },
  },
  {
    key: 'testimonial.session_invite',
    category: 'testimonials',
    purpose: 'Someone was invited to a live testimonial session.',
    audiences: ['COACH', 'MEMBER', 'VOLUNTEER'],
    links: { default: '/client/dashboard/testimonials' },
  },
  {
    key: 'testimonial.approved',
    category: 'testimonials',
    purpose: 'A submitted testimonial was approved and is on the wall.',
    audiences: ['COACH', 'MEMBER'],
    links: { default: '/client/dashboard/testimonials' },
  },

  // --- Earnings and payouts ---------------------------------------------
  {
    key: 'earnings.credited',
    category: 'earnings',
    purpose: 'Money landed in the wallet.',
    audiences: ['COACH', 'VOLUNTEER'],
    links: { default: COACH_EARNINGS },
  },
  {
    key: 'earnings.payout_sent',
    category: 'earnings',
    purpose: 'A payout left for the coach own account.',
    audiences: ['COACH', 'VOLUNTEER'],
    links: { default: COACH_EARNINGS },
  },
  {
    key: 'earnings.payout_failed',
    category: 'earnings',
    purpose: 'A payout failed and needs attention.',
    audiences: ['COACH', 'VOLUNTEER', 'ADMIN', 'SUPER_ADMIN'],
    links: { default: COACH_EARNINGS, ADMIN: '/admin/payroll', SUPER_ADMIN: '/admin/payroll' },
  },

  // --- Courses ----------------------------------------------------------
  {
    key: 'course.enrolled',
    category: 'courses',
    purpose: 'A student enrolled in one of the coach courses.',
    audiences: ['COACH'],
    links: { default: '/coach/provider-dashboard/courses' },
  },
  {
    key: 'course.review_decision',
    category: 'courses',
    purpose: 'An admin approved or rejected a submitted course.',
    audiences: ['COACH'],
    links: { default: '/coach/provider-dashboard/courses' },
  },

  // --- Groups and community --------------------------------------------
  {
    key: 'group.application_decision',
    category: 'group',
    purpose: 'A group leader application was approved or rejected.',
    audiences: ['MEMBER', 'COACH', 'VOLUNTEER'],
    links: { default: '/groups' },
  },
  {
    key: 'group.flagged',
    category: 'moderation',
    purpose: 'An oversight role flagged a listed group for admin review.',
    audiences: ['ADMIN', 'SUPER_ADMIN'],
    links: { default: '/admin/community-moderation' },
  },
  {
    key: 'group.post_created',
    category: 'group',
    purpose: 'Activity in a group the person belongs to.',
    audiences: ['MEMBER', 'COACH', 'VOLUNTEER'],
    links: { default: '/groups' },
  },
  {
    key: 'community.moderation_action',
    category: 'moderation',
    purpose: 'A moderator acted on the person content.',
    audiences: ['MEMBER', 'COACH', 'VOLUNTEER'],
    links: { default: '/community' },
  },

  // --- Friends ----------------------------------------------------------
  {
    key: 'friends.joined_via_invite',
    category: 'friends',
    purpose: 'Someone registered from the person invite link.',
    audiences: ['MEMBER', 'COACH', 'VOLUNTEER'],
    links: { default: '/client/dashboard/friends' },
  },
  {
    key: 'friends.followed',
    category: 'friends',
    purpose: 'Someone started following the person.',
    audiences: ['MEMBER', 'COACH', 'VOLUNTEER'],
    links: { default: '/client/dashboard/friends' },
  },

  // --- Prayer -----------------------------------------------------------
  {
    key: 'prayer.circle_invite',
    category: 'group',
    purpose: 'An invitation to a prayer circle.',
    audiences: ['MEMBER', 'COACH', 'VOLUNTEER'],
    links: { default: '/client/dashboard/prayer-circles' },
  },

  // --- Support and staff queues ----------------------------------------
  {
    key: 'support.ticket_reply',
    category: 'support',
    purpose: 'A reply landed on the person support ticket.',
    audiences: ['MEMBER', 'COACH', 'VOLUNTEER'],
    links: { default: '/client/dashboard/support' },
  },
  {
    key: 'support.ticket_opened',
    category: 'support',
    purpose: 'A new support ticket needs claiming.',
    audiences: ['STAFF', 'ADMIN', 'SUPER_ADMIN'],
    links: { default: '/staff/dashboard/support' },
  },
  {
    key: 'support.case_assigned',
    category: 'support',
    purpose: 'A ChatRestore case was routed to this reviewer.',
    audiences: ['STAFF', 'ADMIN', 'SUPER_ADMIN'],
    links: { default: '/staff/dashboard/reviews' },
  },

  // --- Admin oversight ---------------------------------------------------
  {
    key: 'admin.coach_application',
    category: 'moderation',
    purpose: 'A coach application is waiting for review.',
    audiences: ['ADMIN', 'SUPER_ADMIN'],
    links: { default: '/admin/coaches/applications' },
  },
  {
    key: 'admin.content_approval',
    category: 'moderation',
    purpose: 'Submitted content is waiting for approval.',
    audiences: ['ADMIN', 'SUPER_ADMIN'],
    links: { default: '/admin/content-approval' },
  },
  {
    key: 'admin.booking_volume',
    category: 'moderation',
    purpose: 'The bookings log book has something worth an admin look.',
    audiences: ['ADMIN', 'SUPER_ADMIN'],
    links: { default: ADMIN_BOOKINGS },
  },

  // --- Account milestones ------------------------------------------------
  {
    key: 'account.coach_application_decision',
    category: 'announcements',
    purpose: 'A coach application was approved or rejected, told to the applicant.',
    audiences: ['MEMBER', 'COACH'],
    links: { default: '/coach/provider-dashboard/pricing' },
  },

  // --- Platform-wide -----------------------------------------------------
  {
    key: 'announcement.broadcast',
    category: 'announcements',
    purpose: 'An admin broadcast to the platform.',
    audiences: ['SUPER_ADMIN', 'ADMIN', 'STAFF', 'COACH', 'VOLUNTEER', 'MEMBER'],
    links: { default: NOTIFICATIONS },
  },
  {
    key: 'billing.subscription_changed',
    category: 'billing',
    purpose: 'A plan started, renewed, failed or ended.',
    audiences: ['MEMBER', 'COACH', 'VOLUNTEER'],
    links: { default: '/client/dashboard/settings' },
  },
]

const BY_KEY: ReadonlyMap<string, AlertDefinition> = new Map(ALERTS.map((a) => [a.key, a]))

export function getAlert(key: string): AlertDefinition | undefined {
  return BY_KEY.get(key)
}

/** The alerts a given role can receive. */
export function alertsForRole(role: AlertRole): AlertDefinition[] {
  return ALERTS.filter((a) => a.audiences.includes(role))
}

/**
 * Where this alert lands for this audience.
 *
 * Falls back to `links.default` rather than returning null, because a
 * notification whose link is missing renders as an unclickable row and reads
 * as a bug to the person holding it.
 */
export function linkFor(alert: AlertDefinition, role: AlertRole): string {
  return alert.links[role] ?? alert.links.default
}

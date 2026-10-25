/**
 * The alert catalogue: every notification this platform can raise.
 *
 * notify() is the mechanism and ./links.ts is the address book. This is the
 * third part -- the inventory of what can actually be said, who receives it,
 * and how much it asks of them. Without it, "the coach is alerted about her
 * store" is a claim nobody can check: alerts get added one call site at a
 * time, each picking a category by eye, and no one can answer which role is
 * told what.
 *
 * Pure and database-free, so the completeness questions are unit tests rather
 * than opinions: does every role have an alert set, does every category carry
 * at least one alert, does every alert deep-link somewhere real.
 *
 * WHICH CATEGORY an alert takes follows one rule, so that the next person
 * applies it the same way:
 *
 *   approvals  a decision you were waiting on, about something you submitted.
 *   store      your shop's day-to-day: something sold, something to deliver.
 *   earnings   money that has landed, or failed to.
 *   admin      a queue somebody staffs, not news about your own things.
 *   support    a ticket, either side of it.
 *
 * The LINK is an area, not a URL: dashboardLink() in ./links.ts resolves it
 * per role, so one entry sends a coach to her bookings page and the client who
 * booked to My Coaches without this file knowing either path.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { NotificationCategory, NotificationSeverity } from './categories'
import type { LinkArea } from './links'

/** The roles in prisma/schema.prisma's `Role` enum that can receive alerts. */
export const ALERT_ROLES = ['SUPER_ADMIN', 'ADMIN', 'STAFF', 'COACH', 'VOLUNTEER', 'MEMBER'] as const

export type AlertRole = (typeof ALERT_ROLES)[number]

export interface AlertDefinition {
  /** Stable key. Used in tests and logs; never shown to a person. */
  key: string
  category: NotificationCategory
  /** ACTION and URGENT reach the bell's alert count and the dashboard strip. */
  severity: NotificationSeverity
  /** What this alert is for, in one line. Read by whoever adds the next one. */
  purpose: string
  /** Roles that can receive it. */
  audiences: readonly AlertRole[]
  /** Resolved per recipient by dashboardLink(role, area). */
  area: LinkArea
}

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
    severity: 'ACTION',
    purpose: 'A client requested one of the coach open service slots.',
    audiences: ['COACH'],
    area: 'bookings',
  },
  {
    key: 'booking.confirmed',
    category: 'bookings',
    severity: 'INFO',
    purpose: 'The coach confirmed a request; it is now a scheduled appointment.',
    audiences: ['COACH', 'MEMBER'],
    area: 'bookings',
  },
  {
    key: 'booking.declined',
    category: 'bookings',
    severity: 'INFO',
    purpose: 'The coach could not confirm the requested time.',
    audiences: ['MEMBER'],
    area: 'bookings',
  },
  {
    key: 'booking.withdrawn',
    category: 'bookings',
    severity: 'INFO',
    purpose: 'The client withdrew a pending request.',
    audiences: ['COACH'],
    area: 'bookings',
  },
  {
    key: 'booking.reminder',
    category: 'bookings',
    severity: 'ACTION',
    purpose: 'A confirmed session starts soon.',
    audiences: ['COACH', 'MEMBER'],
    area: 'schedule',
  },
  {
    key: 'booking.completed',
    category: 'bookings',
    severity: 'INFO',
    purpose: 'A session was marked delivered -- the point a testimonial can be asked for.',
    audiences: ['COACH', 'MEMBER'],
    area: 'bookings',
  },

  // --- Schedule ---------------------------------------------------------
  // Separate from `bookings` on purpose: a coach who wants an email the moment
  // a client asks for a slot does not necessarily want one every time an
  // appointment already agreed shifts by ten minutes.
  {
    key: 'schedule.appointment_created',
    category: 'schedule',
    severity: 'INFO',
    purpose: 'An appointment was added to the schedule directly, not through a request.',
    audiences: ['COACH', 'MEMBER'],
    area: 'schedule',
  },
  {
    key: 'schedule.appointment_cancelled',
    category: 'schedule',
    severity: 'ACTION',
    purpose: 'A scheduled appointment was cancelled; the other side has to rebook.',
    audiences: ['COACH', 'MEMBER'],
    area: 'schedule',
  },

  // --- Messages ---------------------------------------------------------
  {
    key: 'chat.storefront_message',
    category: 'chat',
    severity: 'ACTION',
    purpose: 'A visitor asked the coach a question from her storefront.',
    audiences: ['COACH'],
    area: 'messages',
  },
  {
    key: 'chat.direct_message',
    category: 'chat',
    severity: 'INFO',
    purpose: 'A new direct message.',
    audiences: ['COACH', 'MEMBER', 'VOLUNTEER', 'STAFF'],
    area: 'messages',
  },

  // --- The coach's own forum --------------------------------------------
  {
    key: 'forum.post_created',
    category: 'forum',
    severity: 'INFO',
    purpose: 'A member posted in the coach own forum.',
    audiences: ['COACH'],
    area: 'forum',
  },
  {
    key: 'forum.post_pending',
    category: 'forum',
    severity: 'ACTION',
    purpose: 'A forum post is held for the coach to approve.',
    audiences: ['COACH'],
    area: 'forum',
  },
  {
    key: 'forum.member_joined',
    category: 'forum',
    severity: 'INFO',
    purpose: 'Somebody joined the coach forum.',
    audiences: ['COACH'],
    area: 'forum',
  },
  {
    key: 'forum.comment_created',
    category: 'forum',
    severity: 'INFO',
    purpose: 'Somebody replied in a forum thread you are part of.',
    audiences: ['COACH', 'MEMBER'],
    area: 'forum',
  },

  // --- The store, day to day --------------------------------------------
  {
    key: 'store.product_sold',
    category: 'store',
    severity: 'ACTION',
    purpose: 'A digital product sold and the buyer is waiting for it.',
    audiences: ['COACH', 'MEMBER'],
    area: 'orders',
  },
  {
    key: 'store.order_placed',
    category: 'store',
    severity: 'ACTION',
    purpose: 'An order was placed in the MyVow shop for staff to fulfil.',
    audiences: ['ADMIN', 'SUPER_ADMIN', 'STAFF'],
    area: 'orders',
  },
  {
    key: 'course.sold',
    category: 'store',
    severity: 'INFO',
    purpose: 'Somebody bought a paid course; the coach share is credited to the wallet once the sale settles.',
    audiences: ['COACH'],
    area: 'earnings',
  },
  {
    key: 'listing.published',
    category: 'store',
    severity: 'INFO',
    purpose: 'A listing is now live and can be found by buyers.',
    audiences: ['COACH', 'MEMBER'],
    area: 'shop',
  },

  // --- Earnings ---------------------------------------------------------
  {
    key: 'earnings.credited',
    category: 'earnings',
    severity: 'INFO',
    purpose: 'A sale cleared and the money is in the wallet.',
    audiences: ['COACH', 'VOLUNTEER'],
    area: 'earnings',
  },
  {
    key: 'earnings.payout_sent',
    category: 'earnings',
    severity: 'INFO',
    purpose: 'A withdrawal was paid out.',
    audiences: ['COACH', 'VOLUNTEER'],
    area: 'earnings',
  },
  {
    key: 'earnings.dormant_notice',
    category: 'earnings',
    severity: 'ACTION',
    purpose: 'A balance has sat untouched; it will be queued for payout to the seller after the notice period unless they act.',
    audiences: ['COACH', 'VOLUNTEER'],
    area: 'earnings',
  },
  {
    key: 'earnings.chargeback_debited',
    category: 'earnings',
    severity: 'ACTION',
    purpose: 'A card dispute on one of your sales took money from your wallet; if it went below zero, your next earnings repay it.',
    audiences: ['COACH', 'VOLUNTEER'],
    area: 'earnings',
  },
  {
    key: 'earnings.chargeback_reversed',
    category: 'earnings',
    severity: 'INFO',
    purpose: 'A card dispute on one of your sales was won, and the money taken for it was returned to your wallet.',
    audiences: ['COACH', 'VOLUNTEER'],
    area: 'earnings',
  },
  {
    key: 'earnings.payout_failed',
    category: 'earnings',
    severity: 'URGENT',
    purpose: 'A payout failed; somebody is owed money and nothing moved.',
    audiences: ['COACH', 'VOLUNTEER', 'ADMIN', 'SUPER_ADMIN'],
    area: 'earnings',
  },

  // --- Decisions on things you submitted --------------------------------
  {
    key: 'store.product_approved',
    category: 'approvals',
    severity: 'INFO',
    purpose: 'A product you submitted was approved for sale.',
    audiences: ['COACH', 'MEMBER'],
    area: 'shop',
  },
  {
    key: 'store.product_rejected',
    category: 'approvals',
    severity: 'ACTION',
    purpose: 'A product you submitted was rejected and needs changing.',
    audiences: ['COACH', 'MEMBER'],
    area: 'shop',
  },
  {
    key: 'listing.approved',
    category: 'approvals',
    severity: 'INFO',
    purpose: 'A directory listing you submitted was approved.',
    audiences: ['COACH', 'MEMBER'],
    area: 'settings',
  },
  {
    key: 'listing.changes_requested',
    category: 'approvals',
    severity: 'ACTION',
    purpose: 'A reviewer asked for changes before your listing can go live.',
    audiences: ['COACH', 'MEMBER'],
    area: 'settings',
  },
  {
    key: 'listing.rejected',
    category: 'approvals',
    severity: 'INFO',
    purpose: 'A directory listing you submitted was rejected.',
    audiences: ['COACH', 'MEMBER'],
    area: 'settings',
  },
  {
    key: 'course.review_decision',
    category: 'approvals',
    severity: 'INFO',
    purpose: 'A course you submitted for review was decided on.',
    audiences: ['COACH'],
    area: 'courses',
  },
  {
    key: 'account.coach_application_decision',
    category: 'approvals',
    severity: 'INFO',
    purpose: 'Your application to coach on MyVow was decided on.',
    audiences: ['MEMBER', 'COACH'],
    area: 'settings',
  },
  {
    key: 'group.application_decision',
    category: 'approvals',
    severity: 'INFO',
    purpose: 'Your request to join a covenant community was decided on.',
    audiences: ['MEMBER', 'COACH', 'VOLUNTEER'],
    area: 'groups',
  },
  {
    key: 'community.moderation_action',
    category: 'approvals',
    severity: 'ACTION',
    purpose: 'Moderation acted on something you posted.',
    audiences: ['MEMBER', 'COACH', 'VOLUNTEER'],
    area: 'community',
  },

  // --- Reviews and testimonials -----------------------------------------
  {
    key: 'store.review_received',
    category: 'reviews',
    severity: 'INFO',
    purpose: 'A buyer reviewed one of your products.',
    audiences: ['COACH', 'MEMBER'],
    area: 'shop',
  },
  {
    key: 'testimonial.received',
    category: 'reviews',
    severity: 'INFO',
    purpose: 'A client left the coach a testimonial.',
    audiences: ['COACH'],
    area: 'testimonials',
  },
  {
    key: 'testimonial.session_invite',
    category: 'reviews',
    severity: 'ACTION',
    purpose: 'A delivered session is waiting for you to say how it went.',
    audiences: ['COACH', 'MEMBER', 'VOLUNTEER'],
    area: 'testimonials',
  },
  {
    key: 'testimonial.approved',
    category: 'reviews',
    severity: 'INFO',
    purpose: 'A testimonial you wrote is now published.',
    audiences: ['COACH', 'MEMBER'],
    area: 'testimonials',
  },

  // --- What you pay, and what you bought --------------------------------
  {
    key: 'boost.activated',
    category: 'billing',
    severity: 'INFO',
    purpose: 'A boost you paid for is live.',
    audiences: ['COACH', 'MEMBER', 'VOLUNTEER'],
    area: 'boosting',
  },
  {
    key: 'boost.expiring',
    category: 'billing',
    severity: 'ACTION',
    purpose: 'A boost ends soon and can be renewed before it lapses.',
    audiences: ['COACH', 'MEMBER', 'VOLUNTEER'],
    area: 'boosting',
  },
  {
    key: 'boost.expired',
    category: 'billing',
    severity: 'INFO',
    purpose: 'A boost has ended and the placement is gone.',
    audiences: ['COACH', 'MEMBER', 'VOLUNTEER'],
    area: 'boosting',
  },
  {
    key: 'billing.subscription_changed',
    category: 'billing',
    severity: 'INFO',
    purpose: 'A subscription started, changed tier or ended.',
    audiences: ['MEMBER', 'COACH', 'VOLUNTEER'],
    area: 'settings',
  },

  // --- Courses ----------------------------------------------------------
  {
    key: 'course.enrolled',
    category: 'courses',
    severity: 'INFO',
    purpose: 'Somebody enrolled in one of the coach courses.',
    audiences: ['COACH'],
    area: 'courses',
  },

  // --- Covenant communities ---------------------------------------------
  {
    key: 'group.post_created',
    category: 'group',
    severity: 'INFO',
    purpose: 'A new post in a covenant community you belong to.',
    audiences: ['MEMBER', 'COACH', 'VOLUNTEER'],
    area: 'groups',
  },
  {
    key: 'prayer.circle_invite',
    category: 'group',
    severity: 'ACTION',
    purpose: 'You were invited into a prayer circle.',
    audiences: ['MEMBER', 'COACH', 'VOLUNTEER'],
    area: 'groups',
  },

  // --- The community feed -----------------------------------------------
  {
    key: 'community.post_reply',
    category: 'community',
    severity: 'INFO',
    purpose: 'Somebody replied to your post on the community feed.',
    audiences: ['MEMBER', 'COACH', 'VOLUNTEER', 'STAFF'],
    area: 'community',
  },

  // --- Friends ----------------------------------------------------------
  {
    key: 'friends.joined_via_invite',
    category: 'friends',
    severity: 'INFO',
    purpose: 'Somebody you invited joined MyVow, and you are now connected.',
    audiences: ['MEMBER', 'COACH', 'VOLUNTEER'],
    area: 'messages',
  },
  {
    key: 'friends.followed',
    category: 'friends',
    severity: 'INFO',
    purpose: 'Somebody followed you.',
    audiences: ['MEMBER', 'COACH', 'VOLUNTEER'],
    area: 'messages',
  },

  // --- Support ----------------------------------------------------------
  // Its own category rather than part of `admin`: a member needs the reply to
  // their own ticket, and a member never sees an admin queue.
  {
    key: 'support.ticket_reply',
    category: 'support',
    severity: 'ACTION',
    purpose: 'Support replied to your ticket.',
    audiences: ['MEMBER', 'COACH', 'VOLUNTEER'],
    area: 'support',
  },
  {
    key: 'support.ticket_opened',
    category: 'support',
    severity: 'ACTION',
    purpose: 'A new support ticket is waiting to be picked up.',
    audiences: ['STAFF', 'ADMIN', 'SUPER_ADMIN'],
    area: 'support',
  },
  {
    key: 'support.case_assigned',
    category: 'support',
    severity: 'ACTION',
    purpose: 'A support case was assigned to you.',
    audiences: ['STAFF', 'ADMIN', 'SUPER_ADMIN'],
    area: 'support',
  },

  // --- Queues somebody staffs -------------------------------------------
  {
    key: 'listing.submitted',
    category: 'admin',
    severity: 'ACTION',
    purpose: 'A directory listing is waiting for review.',
    audiences: ['ADMIN', 'SUPER_ADMIN'],
    area: 'promotions',
  },
  {
    key: 'boost.purchased_admin',
    category: 'admin',
    severity: 'INFO',
    purpose: 'Somebody bought a boost; visible in the boosting ledger.',
    audiences: ['ADMIN', 'SUPER_ADMIN'],
    area: 'boosting',
  },
  {
    key: 'group.flagged',
    category: 'admin',
    severity: 'URGENT',
    purpose: 'A covenant community was reported and needs looking at now.',
    audiences: ['ADMIN', 'SUPER_ADMIN'],
    area: 'groups',
  },
  {
    key: 'admin.coach_application',
    category: 'admin',
    severity: 'ACTION',
    purpose: 'A coach application is waiting for a decision.',
    audiences: ['ADMIN', 'SUPER_ADMIN'],
    area: 'settings',
  },
  {
    key: 'admin.content_approval',
    category: 'admin',
    severity: 'ACTION',
    purpose: 'Submitted content is waiting for approval.',
    audiences: ['ADMIN', 'SUPER_ADMIN'],
    area: 'events',
  },
  {
    key: 'admin.booking_volume',
    category: 'admin',
    severity: 'INFO',
    purpose: 'Booking volume crossed a threshold worth looking at.',
    audiences: ['ADMIN', 'SUPER_ADMIN'],
    area: 'bookings',
  },

  // --- Announcements ----------------------------------------------------
  {
    key: 'announcement.broadcast',
    category: 'announcements',
    severity: 'INFO',
    purpose: 'A platform-wide announcement from MyVow.',
    audiences: ['SUPER_ADMIN', 'ADMIN', 'STAFF', 'COACH', 'VOLUNTEER', 'MEMBER'],
    area: 'notifications',
  },
]

/** Look an alert up by key. `undefined` for a key that is not in the catalogue. */
export function getAlert(key: string): AlertDefinition | undefined {
  return ALERTS.find((a) => a.key === key)
}

/** Every alert a role can receive, in catalogue order. */
export function alertsForRole(role: AlertRole): AlertDefinition[] {
  return ALERTS.filter((a) => a.audiences.includes(role))
}

/** Every alert filed under a category, in catalogue order. */
export function alertsForCategory(category: NotificationCategory): AlertDefinition[] {
  return ALERTS.filter((a) => a.category === category)
}

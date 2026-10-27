/**
 * Which /admin pages an administrator may hand to one named staff member or
 * ambassador.
 *
 * It is a list in code, not a table, on purpose. Whether a page is safe to
 * give away is a judgement about what the page shows and what its handlers
 * check -- the kind of decision that wants a reviewed diff, not a row an admin
 * can insert. Anything not listed here is not assignable, so adding a page is
 * always a deliberate act and never a side effect of creating the route.
 *
 * Money, identity and access-control surfaces (users, staff, settings, audit
 * log, access grants, withdrawals, wallets, fees, revenue, disputes) are
 * absent deliberately: granting one is close to granting ADMIN. The registry
 * test names them, so putting one here fails a test instead of passing review
 * as a one-line edit.
 */

export type AdminPagePortal = 'STAFF' | 'VOLUNTEER'

export type AdminPageKey = string

export interface AdminPage {
  key: AdminPageKey
  href: string
  /**
   * What the grantee's sidebar row says. It must not repeat a row the portal
   * already carries: "Events" would sit beside the portal's own "Events" and
   * point somewhere else, so the label names which page this is.
   */
  label: string
  description: string
  /**
   * A lucide-react export name, not the component. These values are handed from
   * server code to client components, and a component reference does not
   * serialise across that boundary.
   */
  icon: string
  /**
   * API paths that serve this page and must admit the grantee, in addition to
   * the page itself. Empty when the page's own handlers already decide.
   */
  dataPaths: readonly string[]
  portals: readonly AdminPagePortal[]
  /**
   * True once the page's guard honours a grant. Registered-but-unwired pages
   * stay out of the assignment panel: offering a grant that opens nothing would
   * be worse than not offering it.
   */
  wired: boolean
}

// Offered to staff only, because handing it to an ambassador is the wrong kind
// of grant rather than a bigger one:
//  - chatrestore-cases is pseudonymous clinical triage, pastoral work.
//  - payroll is the team's pay, not outreach work.
//  - reports is programme reporting, and ambassadors already have their own
//    Programs page.
//  - volunteers is the page that manages ambassadors, so granting it to one is
//    a governance problem, not a convenience.
//  - church-briefings and contact-messages are inbound leads that staff follow
//    up, and some contact messages are marked as counseling or prayer requests
//    (see the contact-messages row in src/components/layout/AdminShell.tsx).
//  - bookings and course-reviews are staff operations with no ambassador
//    counterpart.
// Widening any of these is a decision, which is why the registry test pins the
// clinical queue and payroll.
const STAFF_ONLY: readonly AdminPagePortal[] = ['STAFF']

const BOTH_PORTALS: readonly AdminPagePortal[] = ['STAFF', 'VOLUNTEER']

export const ADMIN_PAGES: readonly AdminPage[] = [
  // Round one: broken for the people they were built for today, so wiring
  // these takes nobody's access away.
  {
    key: 'chatrestore-cases',
    href: '/admin/chatrestore-cases',
    label: 'ChatRestore: Case Reviews',
    description: 'The pastoral review queue and the safety-flagged cases beside it.',
    icon: 'HeartHandshake',
    // The two API subtrees the queue's UI calls. STAFF used to be let through
    // them by a hard-coded list in the middleware; this entry is now the only
    // place that list is written down.
    dataPaths: ['/api/admin/reviews', '/api/admin/escalations'],
    portals: STAFF_ONLY,
    wired: true,
  },
  {
    key: 'beneficiaries',
    href: '/admin/beneficiaries',
    label: 'Beneficiaries',
    description: 'People and organisations receiving support.',
    icon: 'UserCheck',
    dataPaths: [],
    portals: BOTH_PORTALS,
    wired: true,
  },
  {
    key: 'events',
    href: '/admin/events',
    label: 'All Events',
    description: 'Every event on the platform, not only the ones you host.',
    icon: 'Calendar',
    dataPaths: [],
    portals: BOTH_PORTALS,
    wired: true,
  },
  {
    key: 'reports',
    href: '/admin/reports',
    label: 'Programme Reports',
    description: 'Platform-wide programme reporting.',
    icon: 'BarChart3',
    dataPaths: [],
    portals: STAFF_ONLY,
    wired: true,
  },

  // Round two: registered so the list is complete, but each still needs its
  // own "who must be granted first" answer before its guard is switched on.

  // Payroll was a round-one page until its data was read. GET /api/payroll
  // returns every employee's record -- staffId is an optional filter, never a scope -- and the
  // page also reads /api/staff, which lists every salary and is ADMIN-only, so a
  // grantee would get a half-working page besides. The staff sidebar's old
  // "My Payroll" row pointed here, but "My Payroll" and this page are two
  // different things: granting this one hands the grantee their colleagues' pay.
  // It stays ADMIN-only until a version scoped to the signed-in person exists,
  // and switching it on then is a deliberate act with a handler to match.
  {
    key: 'payroll',
    href: '/admin/payroll',
    label: 'Staff Payroll',
    description: 'Payroll administration across the team, not your own payslips.',
    icon: 'Wallet',
    dataPaths: [],
    portals: STAFF_ONLY,
    wired: false,
  },
  {
    key: 'church-briefings',
    href: '/admin/church-briefings',
    label: 'Church Briefing Requests',
    description: 'Leads from the public church form.',
    icon: 'HeartHandshake',
    dataPaths: [],
    portals: STAFF_ONLY,
    wired: false,
  },
  {
    key: 'contact-messages',
    href: '/admin/contact-messages',
    label: 'Contact Messages',
    description: 'Messages from the public contact form.',
    icon: 'Mail',
    dataPaths: [],
    portals: STAFF_ONLY,
    wired: false,
  },
  {
    key: 'content-approval',
    href: '/admin/content-approval',
    label: 'Content Approval',
    description: 'Member content waiting for approval.',
    icon: 'ShieldCheck',
    dataPaths: [],
    portals: BOTH_PORTALS,
    wired: false,
  },
  {
    key: 'community-moderation',
    href: '/admin/community-moderation',
    label: 'Community Moderation',
    description: 'Reported posts and members in the community.',
    icon: 'ShieldCheck',
    dataPaths: [],
    portals: BOTH_PORTALS,
    wired: false,
  },
  {
    key: 'group-applications',
    href: '/admin/group-applications',
    label: 'Group Applications',
    description: 'Requests to start a group.',
    icon: 'ClipboardCheck',
    dataPaths: [],
    portals: BOTH_PORTALS,
    wired: false,
  },
  {
    key: 'group-oversight',
    href: '/admin/group-oversight',
    label: 'All-Groups Oversight',
    description: 'Oversight of every group, not only your own.',
    icon: 'ShieldCheck',
    dataPaths: [],
    portals: BOTH_PORTALS,
    wired: false,
  },
  {
    key: 'prayer-circles',
    href: '/admin/prayer-circles',
    label: 'Prayer Circle Oversight',
    description: 'Oversight of every prayer circle.',
    icon: 'HeartHandshake',
    dataPaths: [],
    portals: BOTH_PORTALS,
    wired: false,
  },
  {
    key: 'promotions',
    href: '/admin/promotions',
    label: 'Promotion Requests',
    description: 'Requests to promote content or listings.',
    icon: 'ArrowUpRight',
    dataPaths: [],
    portals: BOTH_PORTALS,
    wired: false,
  },
  {
    key: 'volunteers',
    href: '/admin/volunteers',
    label: 'Volunteers',
    description: 'Volunteer applications and records.',
    icon: 'HeartHandshake',
    dataPaths: [],
    portals: STAFF_ONLY,
    wired: false,
  },
  {
    key: 'media',
    href: '/admin/media',
    label: 'Media',
    description: 'The media library.',
    icon: 'Image',
    dataPaths: [],
    portals: BOTH_PORTALS,
    wired: false,
  },
  {
    key: 'blog',
    href: '/admin/blog',
    label: 'All Blog Posts',
    description: 'Every blog post on the platform, not only your drafts.',
    icon: 'BookOpen',
    dataPaths: [],
    portals: BOTH_PORTALS,
    wired: false,
  },
  {
    key: 'bookings',
    href: '/admin/bookings',
    label: 'Bookings',
    description: 'Session bookings across the platform.',
    icon: 'CalendarCheck',
    dataPaths: [],
    portals: STAFF_ONLY,
    wired: false,
  },
  {
    key: 'course-reviews',
    href: '/admin/course-reviews',
    label: 'Course Reviews',
    description: 'Courses waiting for review.',
    icon: 'ShieldCheck',
    dataPaths: [],
    portals: STAFF_ONLY,
    wired: false,
  },
]

// Exact or followed by "/", never a bare string prefix: /admin/events must not
// claim /admin/eventsomething. Same rule the middleware applies to the review API.
function underPath(pathname: string, base: string): boolean {
  return pathname === base || pathname.startsWith(base + '/')
}

export function adminPageByKey(key: string): AdminPage | undefined {
  return ADMIN_PAGES.find((p) => p.key === key)
}

export function adminPageForPath(pathname: string): AdminPage | undefined {
  return ADMIN_PAGES.find((p) => underPath(pathname, p.href))
}

export function adminPageForDataPath(pathname: string): AdminPage | undefined {
  return ADMIN_PAGES.find((p) => p.dataPaths.some((d) => underPath(pathname, d)))
}

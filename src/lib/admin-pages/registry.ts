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
   * Middleware may admit this page's portal roles (and its `dataPaths`). It is
   * the outer filter's switch and says nothing about what the page then does
   * with them: a `wired` page whose own guard still admits by role lets every
   * member of the portal in. An unwired page is treated by middleware as if it
   * were not in the registry, so the ADMIN floor stays in force.
   */
  wired: boolean
  /**
   * The page's own guard requires an administrator's grant. This is the claim
   * that makes a grant mean something: a grant on a page where it is false is
   * a row that opens nothing today and whose removal closes nothing. Whatever
   * offers or acts on grants (the assignment panel, canOpenAdminPage, the
   * portal sidebar rows) keys on this, never on `wired`, so that a control is
   * never shown that the page does not obey.
   *
   * Implies `wired`. The reverse is the case this field exists for:
   * chatrestore-cases is `wired` so middleware admits STAFF, and still
   * `grantEnforced: false` because its guard is still a role check; Task 13
   * flips it to true together with that guard.
   */
  grantEnforced: boolean
}

// Offered to staff only, because handing it to an ambassador is the wrong kind
// of grant rather than a bigger one:
//  - chatrestore-cases is pseudonymous clinical triage, pastoral work.
//  - payroll is the team's pay, not outreach work.
//  - reports is programme reporting, and ambassadors already have their own
//    Programs page.
//  - beneficiaries is in plaintext with no reveal log, and was never an
//    ambassador's dead link, so granting it to one would be new reach.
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
  {
    // knowledge-submissions, though the route is /admin/knowledge-review: the
    // contributed-material queue below already holds the key knowledge-review,
    // and two pages cannot share one. The key is what a grant is written
    // against, so the one that was already live keeps its name and this one,
    // which has never been granted to anybody, takes the new one.
    key: 'knowledge-submissions',
    href: '/admin/knowledge-review',
    label: 'Knowledge: Submission Review',
    description:
      'Documents awaiting approval before they can be indexed, with the rights each uploader granted.',
    icon: 'FileCheck',
    dataPaths: ['/api/admin/knowledge-review'],
    portals: STAFF_ONLY,
    wired: true,
    // The page calls requireAdminPage and the route calls adminPageActorFrom,
    // so a grant here is what admits a reviewer and unticking one removes
    // their access.
    grantEnforced: true,
  },
  {
    key: 'knowledge-eval',
    href: '/admin/knowledge-eval',
    label: 'Knowledge: Answer Quality',
    description:
      "Questions members asked this library, with candidate passages to mark as answering or not. What the acceptance bar's recall is measured against.",
    icon: 'ClipboardCheck',
    dataPaths: ['/api/admin/knowledge-eval'],
    portals: STAFF_ONLY,
    wired: true,
    // Guarded by the layout beside the page and by adminPageActorFrom in the
    // route. The grant matters more here than on most pages: the queue shows
    // the words members typed to a counselling assistant.
    grantEnforced: true,
  },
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
    // Its guard (src/app/admin/chatrestore-cases/page.tsx) still admits every
    // STAFF member by role, so a grant here changes nothing and unticking one
    // would remove nothing. Task 13 flips the guard and this to true together.
    grantEnforced: false,
  },
  {
    key: 'knowledge-review',
    href: '/admin/knowledge',
    label: 'Knowledge: Contributed Material',
    description:
      'The review queue for contributed sermons and teaching material, the contributors behind it, and the acquisition programme.',
    icon: 'Library',
    // The whole /api/admin/knowledge subtree. STAFF would otherwise be
    // refused by the ADMIN floor on /api/admin before reaching handlers that
    // already gate on STAFF_ROLES -- the same mismatch the chatrestore-cases
    // entry exists to correct, and this entry is the only place the list is
    // written down.
    dataPaths: ['/api/admin/knowledge'],
    // Staff only. Reviewing a rights grant and verifying who an institution
    // is are librarian and compliance work, not outreach work, and the
    // prospect notes beside them are written about people rather than for
    // them. Widening this to ambassadors would be new reach, not a repair.
    portals: STAFF_ONLY,
    wired: true,
    // Its guard (src/app/admin/knowledge/page.tsx) admits every STAFF member
    // by role, as the clinical queue's does, so a grant here would change
    // nothing and unticking one would remove nothing. Flipping both together
    // is a later, deliberate change.
    grantEnforced: false,
  },
  {
    key: 'beneficiaries',
    href: '/admin/beneficiaries',
    label: 'Beneficiaries',
    description: 'People and organisations receiving support.',
    icon: 'UserCheck',
    dataPaths: [],
    // Staff only. The six dead links this plan repairs were all staff sidebar
    // rows, so offering this to ambassadors would be new reach rather than a
    // repair -- and the page shows beneficiary names, email, phone, demographics
    // and needs assessments in plaintext with no reveal log, unlike the member
    // lists beside it. Widening it is a decision for whoever reviews that.
    portals: STAFF_ONLY,
    wired: true,
    grantEnforced: true,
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
    grantEnforced: true,
  },
  {
    key: 'reports',
    href: '/admin/reports',
    label: 'Programme Reports',
    description:
      'Platform-wide head counts: total users and volunteers. Revenue, orders and payments stay with administrators.',
    icon: 'BarChart3',
    dataPaths: [],
    portals: STAFF_ONLY,
    wired: true,
    grantEnforced: true,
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
    grantEnforced: false,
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
    grantEnforced: false,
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
    grantEnforced: false,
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
    grantEnforced: false,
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
    grantEnforced: false,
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
    grantEnforced: false,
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
    grantEnforced: false,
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
    grantEnforced: false,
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
    grantEnforced: false,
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
    grantEnforced: false,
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
    grantEnforced: false,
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
    grantEnforced: false,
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
    grantEnforced: false,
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
    grantEnforced: false,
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

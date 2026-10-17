import {
  ALERT_SEVERITIES,
  CATEGORIES,
  DEFAULT_PREFS,
  RETIRED_CATEGORIES,
  SEVERITIES,
  categoriesForRole,
  isValidCategory,
  isValidSeverity,
  retiredNamesFor,
} from '@/lib/notifications/categories'
import {
  dashboardHome,
  dashboardLink,
  dashboardRoleFor,
  notificationsHref,
} from '@/lib/notifications/links'
import {
  CATEGORY_LABELS,
  categoryLabel,
  isAlert,
  safeNotificationHref,
  timeAgo,
} from '@/components/notifications/notification-format'

describe('notification categories (Slice 25b)', () => {
  it('adds the store and admin categories without dropping the original ones', () => {
    for (const c of ['group', 'community', 'friends', 'chat', 'courses', 'billing', 'announcements']) {
      expect(CATEGORIES).toContain(c)
    }
    for (const c of ['bookings', 'reviews', 'approvals', 'admin']) {
      expect(CATEGORIES).toContain(c)
    }
  })

  it('splits the three buckets that were each doing two jobs (Slice 23)', () => {
    // Their own labels used to admit it: "Community / Forum", "Sales &
    // earnings". One switch for two jobs loses the half you wanted.
    for (const c of ['forum', 'schedule', 'store', 'earnings', 'support']) {
      expect(CATEGORIES).toContain(c)
    }
    // `sales` is retired rather than deleted: a stored row under the old name
    // still carries the person's choice.
    expect(CATEGORIES).not.toContain('sales')
    expect(RETIRED_CATEGORIES.sales).toBe('store')
    expect(retiredNamesFor('store')).toEqual(['sales'])
    expect(retiredNamesFor('bookings')).toEqual([])
  })

  it('has a default and a label for every category', () => {
    for (const c of CATEGORIES) {
      expect(DEFAULT_PREFS[c]).toEqual({ email: expect.any(Boolean), push: false })
      expect(CATEGORY_LABELS[c]).toEqual(expect.any(String))
    }
  })

  it('emails the money, booking, decision and queue categories by default', () => {
    expect(DEFAULT_PREFS.bookings.email).toBe(true)
    expect(DEFAULT_PREFS.schedule.email).toBe(true)
    expect(DEFAULT_PREFS.store.email).toBe(true)
    expect(DEFAULT_PREFS.earnings.email).toBe(true)
    expect(DEFAULT_PREFS.approvals.email).toBe(true)
    expect(DEFAULT_PREFS.support.email).toBe(true)
    expect(DEFAULT_PREFS.admin.email).toBe(true)
    expect(DEFAULT_PREFS.reviews.email).toBe(false)
    // Ambient activity stays off, so the mailbox does not get muted wholesale.
    expect(DEFAULT_PREFS.forum.email).toBe(false)
    expect(DEFAULT_PREFS.community.email).toBe(false)
  })

  it('validates categories and severities', () => {
    expect(isValidCategory('bookings')).toBe(true)
    expect(isValidCategory('nope')).toBe(false)
    expect(isValidCategory(3)).toBe(false)
    expect(SEVERITIES).toEqual(['INFO', 'ACTION', 'URGENT'])
    expect(isValidSeverity('ACTION')).toBe(true)
    expect(isValidSeverity('action')).toBe(false)
    expect(ALERT_SEVERITIES).toEqual(['ACTION', 'URGENT'])
  })

  it('shows a member neither earnings nor admin-queue switches', () => {
    const member = categoriesForRole('MEMBER')
    expect(member).not.toContain('earnings')
    expect(member).not.toContain('admin')
    expect(member).toContain('bookings')
    // But `store` stays: a member who buys a digital product gets its order
    // notices, and a member may sell in the MyVow marketplace too.
    expect(member).toContain('store')
    // And their own support ticket has to reach them.
    expect(member).toContain('support')
  })

  it('shows a coach earnings but not admin queues, and staff both', () => {
    expect(categoriesForRole('COACH')).toContain('earnings')
    expect(categoriesForRole('COACH')).not.toContain('admin')
    for (const role of ['STAFF', 'ADMIN', 'SUPER_ADMIN']) {
      expect(categoriesForRole(role)).toEqual([...CATEGORIES])
    }
  })

  it('falls back to the member set for an unknown or missing role', () => {
    expect(categoriesForRole(undefined)).toEqual(categoriesForRole('MEMBER'))
    expect(categoriesForRole('WHATEVER')).toEqual(categoriesForRole('MEMBER'))
  })
})

describe('notification links (Slice 25b)', () => {
  it('maps every stored role onto its dashboard', () => {
    expect(dashboardRoleFor('SUPER_ADMIN')).toBe('ADMIN')
    expect(dashboardRoleFor('GUEST')).toBe('MEMBER')
    expect(dashboardRoleFor(null)).toBe('MEMBER')
    expect(dashboardHome('COACH')).toBe('/coach/provider-dashboard')
    expect(dashboardHome('VOLUNTEER')).toBe('/ambassador/dashboard')
    expect(dashboardHome('ADMIN')).toBe('/admin')
  })

  it('keeps every notification centre inside a dashboard', () => {
    for (const role of ['MEMBER', 'VOLUNTEER', 'COACH', 'STAFF', 'ADMIN', 'SUPER_ADMIN', undefined]) {
      expect(notificationsHref(role)).toMatch(/^\/(client\/dashboard|ambassador\/dashboard|coach\/provider-dashboard|staff\/dashboard|admin)\/notifications$/)
    }
  })

  it('sends the same booking event to different pages per role', () => {
    expect(dashboardLink('COACH', 'schedule')).toBe('/coach/provider-dashboard/schedule')
    expect(dashboardLink('MEMBER', 'schedule')).toBe('/client/dashboard/my-coaches')
    expect(dashboardLink('COACH', 'messages')).toBe('/coach/provider-dashboard/messages')
    expect(dashboardLink('MEMBER', 'messages')).toBe('/client/dashboard/friends')
  })

  it('falls back to the notification centre when a role has no such page', () => {
    expect(dashboardLink('VOLUNTEER', 'earnings')).toBe('/ambassador/dashboard/notifications')
    expect(dashboardLink('MEMBER', 'courses')).toBe('/client/dashboard/notifications')
  })
})

describe('notification display helpers (Slice 25b)', () => {
  const now = new Date('2026-10-12T12:00:00Z')

  it('formats relative times deterministically', () => {
    expect(timeAgo('2026-10-12T11:59:30Z', now)).toBe('just now')
    expect(timeAgo('2026-10-12T11:55:00Z', now)).toBe('5 min ago')
    expect(timeAgo('2026-10-12T09:00:00Z', now)).toBe('3 h ago')
    expect(timeAgo('2026-10-10T12:00:00Z', now)).toBe('2 d ago')
    expect(timeAgo('2026-09-01T12:00:00Z', now)).toBe('2026-09-01')
    expect(timeAgo('not a date', now)).toBe('')
  })

  it('only follows same-site links', () => {
    expect(safeNotificationHref('/coach/provider-dashboard/schedule')).toBe('/coach/provider-dashboard/schedule')
    expect(safeNotificationHref('https://evil.example')).toBeNull()
    expect(safeNotificationHref('//evil.example/x')).toBeNull()
    expect(safeNotificationHref('/\\evil.example')).toBeNull()
    expect(safeNotificationHref('javascript:alert(1)')).toBeNull()
    expect(safeNotificationHref(null)).toBeNull()
    expect(safeNotificationHref('')).toBeNull()
  })

  it('treats ACTION and URGENT as alerts', () => {
    expect(isAlert({ severity: 'ACTION' })).toBe(true)
    expect(isAlert({ severity: 'URGENT' })).toBe(true)
    expect(isAlert({ severity: 'INFO' })).toBe(false)
  })

  it('labels unknown legacy categories without crashing', () => {
    expect(categoryLabel('system')).toBe('General')
    expect(categoryLabel('bookings')).toBe('Bookings')
  })
})

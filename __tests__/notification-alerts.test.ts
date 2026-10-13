/**
 * The alert catalogue's completeness rules.
 *
 * These are the questions the catalogue exists to answer, so they are tests
 * rather than review comments: every alert routes under a real category,
 * every audience has somewhere to land, and no role is left with nothing.
 */
import { CATEGORIES, DEFAULT_PREFS, CATEGORY_LABELS, isValidCategory } from '@/lib/notifications/categories'
import {
  ALERTS,
  ALERT_ROLES,
  alertsForRole,
  getAlert,
  linkFor,
  type AlertRole,
} from '@/lib/notifications/events'

describe('categories', () => {
  it('has a DEFAULT_PREFS row for every category', () => {
    for (const category of CATEGORIES) {
      expect(DEFAULT_PREFS[category]).toBeDefined()
    }
    expect(Object.keys(DEFAULT_PREFS).sort()).toEqual([...CATEGORIES].sort())
  })

  it('has a reader label for every category', () => {
    for (const category of CATEGORIES) {
      expect(CATEGORY_LABELS[category]).toBeTruthy()
    }
  })

  it('keeps push off by default everywhere -- a device must opt in first', () => {
    for (const category of CATEGORIES) {
      expect(DEFAULT_PREFS[category].push).toBe(false)
    }
  })

  it('defaults email on for money and commitments', () => {
    for (const category of ['bookings', 'earnings', 'billing', 'store'] as const) {
      expect(DEFAULT_PREFS[category].email).toBe(true)
    }
  })

  it('defaults email off for ambient social activity', () => {
    for (const category of ['forum', 'testimonials', 'community', 'friends'] as const) {
      expect(DEFAULT_PREFS[category].email).toBe(false)
    }
  })

  it('separates bookings from group, so one cannot be silenced by the other', () => {
    expect(isValidCategory('bookings')).toBe(true)
    expect(DEFAULT_PREFS.bookings).not.toBe(DEFAULT_PREFS.group)
  })

  it('rejects an unknown category', () => {
    expect(isValidCategory('nope')).toBe(false)
    expect(isValidCategory(null)).toBe(false)
    expect(isValidCategory(7)).toBe(false)
  })
})

describe('the alert catalogue', () => {
  it('has unique keys', () => {
    const keys = ALERTS.map((a) => a.key)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('routes every alert under a real category', () => {
    for (const alert of ALERTS) {
      expect(isValidCategory(alert.category)).toBe(true)
    }
  })

  it('names at least one audience for every alert', () => {
    for (const alert of ALERTS) {
      expect(alert.audiences.length).toBeGreaterThan(0)
    }
  })

  it('uses only real roles as audiences', () => {
    for (const alert of ALERTS) {
      for (const role of alert.audiences) {
        expect(ALERT_ROLES).toContain(role)
      }
    }
  })

  it('gives every alert a non-empty default link', () => {
    for (const alert of ALERTS) {
      expect(alert.links.default).toMatch(/^\//)
    }
  })

  it('says what every alert is for', () => {
    for (const alert of ALERTS) {
      expect(alert.purpose.trim().length).toBeGreaterThan(10)
    }
  })

  it('finds an alert by key, and nothing by a key that does not exist', () => {
    expect(getAlert('booking.requested')?.category).toBe('bookings')
    expect(getAlert('booking.invented')).toBeUndefined()
  })
})

describe('coverage per role', () => {
  it.each([...ALERT_ROLES])('leaves %s with an alert set', (role) => {
    expect(alertsForRole(role as AlertRole).length).toBeGreaterThan(0)
  })

  it('covers every step of the coach workflow the owner stated', () => {
    const coachKeys = alertsForRole('COACH').map((a) => a.key)
    // register -> set up store -> set up forum -> receive booking ->
    // deliver booking -> receive testimonial -> earn money
    for (const key of [
      'forum.post_created',
      'booking.requested',
      'booking.completed',
      'testimonial.received',
      'earnings.credited',
    ]) {
      expect(coachKeys).toContain(key)
    }
  })

  it('tells the coach about her store: bookings, messages, forum and sales', () => {
    const categories = new Set(alertsForRole('COACH').map((a) => a.category))
    for (const category of ['bookings', 'chat', 'forum', 'store', 'earnings', 'testimonials'] as const) {
      expect(categories).toContain(category)
    }
  })

  it('gives admins the moderation and oversight queues', () => {
    const adminKeys = alertsForRole('ADMIN').map((a) => a.key)
    expect(adminKeys).toContain('listing.submitted')
    expect(adminKeys).toContain('admin.coach_application')
    expect(adminKeys).toContain('boost.purchased_admin')
  })

  it('reaches every role with a broadcast', () => {
    const broadcast = getAlert('announcement.broadcast')
    expect(broadcast).toBeDefined()
    for (const role of ALERT_ROLES) {
      expect(broadcast!.audiences).toContain(role)
    }
  })
})

describe('linkFor', () => {
  it('sends the coach and the client to different places for one event', () => {
    const confirmed = getAlert('booking.confirmed')!
    expect(linkFor(confirmed, 'COACH')).toBe('/coach/provider-dashboard/bookings')
    expect(linkFor(confirmed, 'MEMBER')).toBe('/client/dashboard/my-coaches')
  })

  it('falls back to the default rather than returning a dead link', () => {
    const requested = getAlert('booking.requested')!
    // MEMBER is not an audience for this one and has no entry; the fallback
    // still has to be a usable path.
    expect(linkFor(requested, 'MEMBER')).toBe(requested.links.default)
    expect(linkFor(requested, 'MEMBER')).toMatch(/^\//)
  })

  it('never returns an empty link for any alert and any role', () => {
    for (const alert of ALERTS) {
      for (const role of ALERT_ROLES) {
        expect(linkFor(alert, role)).toMatch(/^\//)
      }
    }
  })
})

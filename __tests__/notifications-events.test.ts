/**
 * The alert catalogue (src/lib/notifications/events.ts).
 *
 * The catalogue exists so that "every role is alerted about the things that
 * matter to it" is a test rather than an opinion. These are the completeness
 * questions: does every alert name a real category, a real severity and a real
 * link area; does every role have an alert set; does every category carry at
 * least one alert; and does every alert resolve to a same-site link for each
 * of its audiences.
 *
 * Pure: no database, no fetch, no React.
 */
import {
  ALERTS,
  ALERT_ROLES,
  alertsForCategory,
  alertsForRole,
  getAlert,
  type AlertRole,
} from '@/lib/notifications/events'
import { CATEGORIES, SEVERITIES, isValidCategory, isValidSeverity } from '@/lib/notifications/categories'
import { dashboardLink, notificationsHref } from '@/lib/notifications/links'
import { safeNotificationHref } from '@/components/notifications/notification-format'

describe('the alert catalogue', () => {
  it('has a unique key for every alert', () => {
    const keys = ALERTS.map((a) => a.key)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('names a real category and a real severity on every alert', () => {
    for (const alert of ALERTS) {
      expect(isValidCategory(alert.category)).toBe(true)
      expect(isValidSeverity(alert.severity)).toBe(true)
    }
  })

  it('gives every alert at least one audience, all of them real roles', () => {
    for (const alert of ALERTS) {
      expect(alert.audiences.length).toBeGreaterThan(0)
      for (const role of alert.audiences) {
        expect(ALERT_ROLES).toContain(role)
      }
      // A role listed twice would double-send if a producer ever iterates.
      expect(new Set(alert.audiences).size).toBe(alert.audiences.length)
    }
  })

  it('says what every alert is for, so the next one can be placed consistently', () => {
    for (const alert of ALERTS) {
      expect(alert.purpose.trim().length).toBeGreaterThan(10)
    }
  })

  it('gives every role an alert set', () => {
    for (const role of ALERT_ROLES) {
      expect(alertsForRole(role).length).toBeGreaterThan(0)
    }
  })

  it('carries at least one alert for every category, so no switch is dead', () => {
    for (const category of CATEGORIES) {
      expect(alertsForCategory(category).length).toBeGreaterThan(0)
    }
  })

  it('uses every severity, so the alert strip and the bell both have traffic', () => {
    for (const severity of SEVERITIES) {
      expect(ALERTS.some((a) => a.severity === severity)).toBe(true)
    }
  })

  it('resolves a same-site link for every audience of every alert', () => {
    for (const alert of ALERTS) {
      for (const role of alert.audiences) {
        const href = dashboardLink(role, alert.area)
        expect(safeNotificationHref(href)).toBe(href)
        expect(href.startsWith('/')).toBe(true)
      }
    }
  })

  it('finds an alert by key, and nothing for a key that is not in it', () => {
    expect(getAlert('booking.requested')?.category).toBe('bookings')
    expect(getAlert('no.such.alert')).toBeUndefined()
  })
})

describe('the routing rule the catalogue follows', () => {
  it('files a decision on your own submission under approvals, not under the thing it was about', () => {
    // A rejected product is a decision, not store activity: somebody who muted
    // store email because they sell a lot still needs to hear this one.
    expect(getAlert('store.product_rejected')?.category).toBe('approvals')
    expect(getAlert('listing.changes_requested')?.category).toBe('approvals')
    // While the shop's own day-to-day stays under store.
    expect(getAlert('store.product_sold')?.category).toBe('store')
  })

  it('keeps a queue somebody staffs out of the categories a member can see', () => {
    const memberFacing = new Set(alertsForRole('MEMBER').map((a) => a.category))
    expect(memberFacing.has('admin')).toBe(false)
    // But a member's own support ticket still reaches them.
    expect(memberFacing.has('support')).toBe(true)
  })

  it('separates the money that landed from the order waiting to be delivered', () => {
    expect(getAlert('earnings.credited')?.category).toBe('earnings')
    expect(getAlert('store.product_sold')?.category).toBe('store')
  })

  it('separates a request for a slot from an agreed appointment moving', () => {
    expect(getAlert('booking.requested')?.category).toBe('bookings')
    expect(getAlert('schedule.appointment_cancelled')?.category).toBe('schedule')
  })

  it("separates a coach's own forum from the global community feed", () => {
    expect(getAlert('forum.post_pending')?.category).toBe('forum')
    expect(getAlert('community.post_reply')?.category).toBe('community')
    // And they are genuinely two different pages for a coach, which is the
    // reason they are two categories.
    expect(dashboardLink('COACH', 'forum')).not.toBe(dashboardLink('COACH', 'community'))
  })

  it('treats a failed payout as urgent, because somebody is owed money', () => {
    expect(getAlert('earnings.payout_failed')?.severity).toBe('URGENT')
  })

  it('asks something of the recipient only where something is actually waiting', () => {
    expect(getAlert('booking.requested')?.severity).toBe('ACTION')
    expect(getAlert('booking.confirmed')?.severity).toBe('INFO')
  })
})

describe('where each audience of a shared alert lands', () => {
  it('sends a coach and her client to their own pages for the same booking', () => {
    const alert = getAlert('booking.confirmed')!
    expect(alert.audiences).toEqual(expect.arrayContaining(['COACH', 'MEMBER']))
    const coach = dashboardLink('COACH', alert.area)
    const client = dashboardLink('MEMBER', alert.area)
    expect(coach).not.toBe(client)
    expect(coach.startsWith('/coach/')).toBe(true)
    expect(client.startsWith('/client/')).toBe(true)
  })

  it('sends a coach her own testimonial to her own testimonials page', () => {
    // She had no such page, so this alert used to fall back to her
    // notification centre. Closing the deliver -> testimonial gap gave her
    // one, and this is what stops the link quietly reverting to the fallback.
    const alert = getAlert('testimonial.received')!
    const href = dashboardLink('COACH', alert.area)
    expect(href).toBe('/coach/provider-dashboard/testimonials')
    expect(href).not.toBe(notificationsHref('COACH'))
  })

  it('falls back to the role notification centre rather than a dead link', () => {
    // ADMIN has no support page. The alert still has somewhere to go, which is
    // the point of the fallback: a missing row is never a dead link.
    const alert = getAlert('support.ticket_opened')!
    expect(alert.audiences).toContain('ADMIN')
    expect(dashboardLink('ADMIN', alert.area)).toBe(notificationsHref('ADMIN'))
    // While a role that does have the page goes to the page.
    expect(dashboardLink('STAFF', alert.area)).toBe('/staff/dashboard/support')
  })

  it('keeps every landing page inside the recipient own dashboard', () => {
    const prefixes: Record<AlertRole, string> = {
      SUPER_ADMIN: '/admin',
      ADMIN: '/admin',
      STAFF: '/staff/',
      COACH: '/coach/',
      VOLUNTEER: '/ambassador/',
      MEMBER: '/client/',
    }
    for (const alert of ALERTS) {
      for (const role of alert.audiences) {
        expect(dashboardLink(role, alert.area).startsWith(prefixes[role])).toBe(true)
      }
    }
  })
})

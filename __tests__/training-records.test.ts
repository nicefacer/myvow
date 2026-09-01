import { hasCurrentBadge, canAccessProviderCourse } from '@/lib/training/records'

const NOW = new Date('2026-09-01T12:00:00Z')

describe('hasCurrentBadge', () => {
  it('an unexpired record confers a badge', () => {
    expect(hasCurrentBadge([{ expiresAt: new Date('2027-01-01T00:00:00Z') }], NOW)).toBe(true)
  })

  it('an expired record does not', () => {
    expect(hasCurrentBadge([{ expiresAt: new Date('2026-08-01T00:00:00Z') }], NOW)).toBe(false)
  })

  // Some training genuinely is one-off.
  it('a record with no expiry always confers a badge', () => {
    expect(hasCurrentBadge([{ expiresAt: null }], NOW)).toBe(true)
  })

  it('one current record among expired ones is enough', () => {
    expect(
      hasCurrentBadge(
        [
          { expiresAt: new Date('2025-01-01T00:00:00Z') },
          { expiresAt: new Date('2026-08-31T00:00:00Z') },
          { expiresAt: new Date('2027-06-01T00:00:00Z') },
        ],
        NOW
      )
    ).toBe(true)
  })

  it('no records means no badge', () => {
    expect(hasCurrentBadge([], NOW)).toBe(false)
  })

  it('a record expiring exactly now has lapsed', () => {
    expect(hasCurrentBadge([{ expiresAt: NOW }], NOW)).toBe(false)
  })
})

describe('canAccessProviderCourse', () => {
  it('a subscription alone grants access', () => {
    expect(canAccessProviderCourse({ hasActiveSubscription: true, hasPaidEnrollment: false })).toBe(
      true
    )
  })

  it('a paid enrollment alone grants access', () => {
    expect(canAccessProviderCourse({ hasActiveSubscription: false, hasPaidEnrollment: true })).toBe(
      true
    )
  })

  it('both grants access', () => {
    expect(canAccessProviderCourse({ hasActiveSubscription: true, hasPaidEnrollment: true })).toBe(
      true
    )
  })

  // The one that matters: neither must not fall through to allowed.
  it('neither refuses access', () => {
    expect(canAccessProviderCourse({ hasActiveSubscription: false, hasPaidEnrollment: false })).toBe(
      false
    )
  })
})

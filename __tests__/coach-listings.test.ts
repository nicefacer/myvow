/**
 * The free-or-paid rule for directory listings, and slug collision.
 *
 * Pinned review item: a paid listing that is rejected must never have been
 * charged. That is a property of WHEN the fee falls due, which `feeIsDue`
 * encodes -- never at submission, only once a reviewer has approved.
 */
import { feeIsDue, formatMinor, listingSlug, feeTierOptions } from '@/lib/coach/listings'

describe('feeIsDue', () => {
  it('never charges for a free listing, at any review stage', () => {
    for (const status of ['PENDING', 'APPROVED', 'CHANGES_REQUESTED', 'REJECTED', 'PAID', 'LIVE'] as const) {
      expect(feeIsDue({ isFree: true, promotionStatus: status })).toBe(false)
    }
  })

  it('does not charge a paid listing at submission', () => {
    // Nothing has been agreed to publish yet, so nothing is owed.
    expect(feeIsDue({ isFree: false, promotionStatus: 'PENDING' })).toBe(false)
  })

  it('charges a paid listing once it is approved', () => {
    expect(feeIsDue({ isFree: false, promotionStatus: 'APPROVED' })).toBe(true)
  })

  it('does NOT charge a paid listing that was rejected', () => {
    // The pinned case. Charging for a listing that is then turned down is the
    // worst available ordering, which is why review comes before payment.
    expect(feeIsDue({ isFree: false, promotionStatus: 'REJECTED' })).toBe(false)
  })

  it('does not charge while changes are being asked for', () => {
    expect(feeIsDue({ isFree: false, promotionStatus: 'CHANGES_REQUESTED' })).toBe(false)
  })

  it('does not charge again once paid or live', () => {
    expect(feeIsDue({ isFree: false, promotionStatus: 'PAID' })).toBe(false)
    expect(feeIsDue({ isFree: false, promotionStatus: 'LIVE' })).toBe(false)
  })

  it('owes nothing before a review request exists', () => {
    expect(feeIsDue({ isFree: false, promotionStatus: null })).toBe(false)
  })
})

describe('listingSlug', () => {
  it('slugs a title', () => {
    expect(listingSlug('Marriage Restoration')).toMatch(/^marriage-restoration-[a-z0-9]{1,6}$/)
  })

  it('does not collide for the same title', () => {
    // `slug` is @unique, and two coaches submitting the same programme name in
    // one week is the expected case, not an edge one.
    const slugs = new Set(Array.from({ length: 50 }, () => listingSlug('Marriage Restoration')))
    expect(slugs.size).toBeGreaterThan(40)
  })

  it('strips punctuation and collapses runs', () => {
    expect(listingSlug('Hope & Healing!! (2026)')).toMatch(/^hope-healing-2026-/)
  })

  it('falls back rather than producing a bare suffix', () => {
    expect(listingSlug('!!!')).toMatch(/^listing-[a-z0-9]{1,6}$/)
  })

  it('caps a very long title', () => {
    const slug = listingSlug('a'.repeat(300))
    expect(slug.length).toBeLessThanOrEqual(80 + 7)
  })
})

describe('formatMinor', () => {
  it('renders minor units without a float round trip', () => {
    expect(formatMinor(1999, 'USD')).toBe('USD 19.99')
    expect(formatMinor(0, 'USD')).toBe('USD 0.00')
    expect(formatMinor(100000, 'GBP')).toBe('GBP 1000.00')
  })

  it('keeps the cents that a float would lose', () => {
    expect(formatMinor(2345, 'USD')).toBe('USD 23.45')
  })
})

describe('feeTierOptions', () => {
  it('offers at least one tier, each with an amount and a label', () => {
    const tiers = feeTierOptions()
    expect(tiers.length).toBeGreaterThan(0)
    for (const tier of tiers) {
      expect(tier.amount).toBeGreaterThan(0)
      expect(tier.boostDays).toBeGreaterThan(0)
      expect(tier.label.trim()).not.toBe('')
      expect(tier.tier.trim()).not.toBe('')
    }
  })
})

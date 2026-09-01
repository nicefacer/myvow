import { priceForTier, canInvitePartner } from '@/lib/courses/enrollment-rules'

const course = { singlePriceCents: 3900, couplePriceCents: 5900 }

describe('priceForTier', () => {
  it('charges the single price for one seat', () => {
    expect(priceForTier(course, 'SINGLE')).toBe(3900)
  })

  it('charges the couple price for two seats', () => {
    expect(priceForTier(course, 'COUPLE')).toBe(5900)
  })

  // The couple tier exists to be better value than two singles; if it is not,
  // the pricing is misconfigured and nobody would buy it.
  it('the couple price is less than two singles in the seeded example', () => {
    expect(course.couplePriceCents).toBeLessThan(course.singlePriceCents * 2)
  })

  // Provider training has no couple tier; falling back to the single price
  // would silently sell a seat nobody asked for.
  it('refuses a couple tier on a course that has no couple price', () => {
    expect(() =>
      priceForTier({ singlePriceCents: 9900, couplePriceCents: null }, 'COUPLE')
    ).toThrow()
  })

  it('still serves the single tier on a course with no couple price', () => {
    expect(priceForTier({ singlePriceCents: 9900, couplePriceCents: null }, 'SINGLE')).toBe(9900)
  })
})

describe('canInvitePartner', () => {
  it('allows a couple-tier enrollment with no partner yet', () => {
    expect(
      canInvitePartner({ tier: 'COUPLE', partnerSubjectId: null, partnerAcceptedAt: null })
    ).toEqual({ ok: true })
  })

  // The tier bought one seat. Inviting on it would give away a second.
  it('refuses on a single tier', () => {
    expect(
      canInvitePartner({ tier: 'SINGLE', partnerSubjectId: null, partnerAcceptedAt: null })
    ).toEqual({ ok: false, reason: 'SINGLE_TIER' })
  })

  it('refuses once a partner has accepted', () => {
    expect(
      canInvitePartner({
        tier: 'COUPLE',
        partnerSubjectId: '11111111-1111-1111-1111-111111111111',
        partnerAcceptedAt: new Date(),
      })
    ).toEqual({ ok: false, reason: 'ALREADY_ACCEPTED' })
  })

  it('refuses when a partner subject is set even without an acceptance time', () => {
    expect(
      canInvitePartner({
        tier: 'COUPLE',
        partnerSubjectId: '11111111-1111-1111-1111-111111111111',
        partnerAcceptedAt: null,
      })
    ).toEqual({ ok: false, reason: 'ALREADY_ACCEPTED' })
  })

  it('allows re-inviting when an invite was sent but never accepted', () => {
    expect(
      canInvitePartner({ tier: 'COUPLE', partnerSubjectId: null, partnerAcceptedAt: null })
    ).toEqual({ ok: true })
  })
})

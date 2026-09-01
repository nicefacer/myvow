import {
  validateDiscountCode,
  type DiscountCandidate,
  type DiscountContext,
} from '@/lib/pricing/discounts'

const NOW = new Date('2026-09-01T12:00:00Z')

function candidate(over: Partial<DiscountCandidate> = {}): DiscountCandidate {
  return {
    ownerType: 'COUNSELOR',
    ownerCounselorId: 'counselor-a',
    ownerChurchId: null,
    discountType: 'PERCENTAGE',
    discountValue: 2500,
    currency: null,
    maxRedemptions: 100,
    currentRedemptions: 0,
    perClientLimit: 1,
    validFrom: new Date('2026-08-01T00:00:00Z'),
    validUntil: new Date('2026-10-01T00:00:00Z'),
    isActive: true,
    ...over,
  }
}

function context(over: Partial<DiscountContext> = {}): DiscountContext {
  return {
    counselorId: 'counselor-a',
    subjectChurchIds: [],
    currency: 'USD',
    grossCents: 20000,
    subjectRedemptions: 0,
    now: NOW,
    ...over,
  }
}

describe('validateDiscountCode — approval', () => {
  it('applies a percentage discount', () => {
    expect(validateDiscountCode(candidate(), context())).toEqual({
      status: 'APPROVED',
      discountCents: 5000,
    })
  })

  it('applies a fixed-amount discount', () => {
    const c = candidate({ discountType: 'FIXED_AMOUNT', discountValue: 2500, currency: 'USD' })
    expect(validateDiscountCode(c, context())).toEqual({ status: 'APPROVED', discountCents: 2500 })
  })

  it('a 100% code yields a free booking, not a negative one', () => {
    const c = candidate({ discountValue: 10000 })
    expect(validateDiscountCode(c, context())).toEqual({
      status: 'APPROVED',
      discountCents: 20000,
    })
  })

  it('caps a fixed-amount code larger than the price at the price', () => {
    const c = candidate({ discountType: 'FIXED_AMOUNT', discountValue: 999999, currency: 'USD' })
    expect(validateDiscountCode(c, context())).toEqual({
      status: 'APPROVED',
      discountCents: 20000,
    })
  })

  it('never produces a discount above the gross, at any percentage', () => {
    for (let bps = 0; bps <= 10000; bps += 13) {
      const verdict = validateDiscountCode(candidate({ discountValue: bps }), context())
      if (verdict.status !== 'APPROVED') throw new Error('expected approval')
      expect(verdict.discountCents).toBeGreaterThanOrEqual(0)
      expect(verdict.discountCents).toBeLessThanOrEqual(20000)
    }
  })
})

// The security boundary. A code owned by one counselor applying to another's
// service would let one counselor spend another's margin.
describe('validateDiscountCode — OWNER_MISMATCH is a security boundary', () => {
  it('REGRESSION: a counselor code is rejected for every other counselor', () => {
    for (const owner of ['counselor-a', 'counselor-b', 'counselor-c']) {
      for (const booking of ['counselor-a', 'counselor-b', 'counselor-c']) {
        const verdict = validateDiscountCode(
          candidate({ ownerCounselorId: owner }),
          context({ counselorId: booking })
        )
        if (owner === booking) {
          expect(verdict.status).toBe('APPROVED')
        } else {
          expect(verdict).toEqual({ status: 'REJECTED', reason: 'OWNER_MISMATCH' })
        }
      }
    }
  })

  it('rejects a counselor-owned code with no owner set', () => {
    expect(validateDiscountCode(candidate({ ownerCounselorId: null }), context())).toEqual({
      status: 'REJECTED',
      reason: 'OWNER_MISMATCH',
    })
  })

  it('a PLATFORM code applies to any counselor', () => {
    const c = candidate({ ownerType: 'PLATFORM', ownerCounselorId: null })
    expect(validateDiscountCode(c, context({ counselorId: 'anyone' })).status).toBe('APPROVED')
  })

  // Church codes are modelled but unusable until D wires church membership.
  it('a CHURCH code is rejected in the counselor lane for now', () => {
    const c = candidate({ ownerType: 'CHURCH', ownerCounselorId: null })
    expect(validateDiscountCode(c, context())).toEqual({
      status: 'REJECTED',
      reason: 'OWNER_MISMATCH',
    })
  })
})

describe('validateDiscountCode — rejections', () => {
  it('rejects an inactive code', () => {
    expect(validateDiscountCode(candidate({ isActive: false }), context())).toEqual({
      status: 'REJECTED',
      reason: 'COUPON_INACTIVE',
    })
  })

  it('rejects a code before it starts', () => {
    const c = candidate({ validFrom: new Date('2026-09-02T00:00:00Z') })
    expect(validateDiscountCode(c, context())).toEqual({
      status: 'REJECTED',
      reason: 'COUPON_EXPIRED',
    })
  })

  it('rejects a code after it ends', () => {
    const c = candidate({ validUntil: new Date('2026-08-31T00:00:00Z') })
    expect(validateDiscountCode(c, context())).toEqual({
      status: 'REJECTED',
      reason: 'COUPON_EXPIRED',
    })
  })

  it('accepts a code exactly at its final instant', () => {
    const c = candidate({ validUntil: NOW })
    expect(validateDiscountCode(c, context()).status).toBe('APPROVED')
  })

  it('rejects a code at its redemption cap', () => {
    const c = candidate({ maxRedemptions: 500, currentRedemptions: 500 })
    expect(validateDiscountCode(c, context())).toEqual({
      status: 'REJECTED',
      reason: 'MAX_REDEMPTIONS_REACHED',
    })
  })

  it('accepts a code one below its cap', () => {
    const c = candidate({ maxRedemptions: 500, currentRedemptions: 499 })
    expect(validateDiscountCode(c, context()).status).toBe('APPROVED')
  })

  it('rejects a fixed-amount code in another currency', () => {
    const c = candidate({ discountType: 'FIXED_AMOUNT', discountValue: 2500, currency: 'USD' })
    expect(validateDiscountCode(c, context({ currency: 'NGN' }))).toEqual({
      status: 'REJECTED',
      reason: 'CURRENCY_MISMATCH',
    })
  })

  it('a percentage code is currency-agnostic', () => {
    expect(validateDiscountCode(candidate(), context({ currency: 'NGN' })).status).toBe('APPROVED')
  })

  it('rejects a subject who has hit the per-client limit', () => {
    expect(validateDiscountCode(candidate(), context({ subjectRedemptions: 1 }))).toEqual({
      status: 'REJECTED',
      reason: 'PER_CLIENT_LIMIT_REACHED',
    })
  })

  it('allows a second redemption when the limit permits it', () => {
    const c = candidate({ perClientLimit: 2 })
    expect(validateDiscountCode(c, context({ subjectRedemptions: 1 })).status).toBe('APPROVED')
  })
})

// Church codes were rejected by construction until church tenancy existed.
// Now they resolve against the buyer's active memberships.
describe('validateDiscountCode — CHURCH scoping', () => {
  const CHURCH_A = '11111111-1111-1111-1111-111111111111'
  const CHURCH_B = '22222222-2222-2222-2222-222222222222'

  function churchCandidate(ownerChurchId: string | null): DiscountCandidate {
    return { ...candidate(), ownerType: 'CHURCH', ownerCounselorId: null, ownerChurchId }
  }

  it('REGRESSION: a church code applies to that church and no other', () => {
    for (const owner of [CHURCH_A, CHURCH_B]) {
      for (const memberOf of [CHURCH_A, CHURCH_B]) {
        const verdict = validateDiscountCode(
          churchCandidate(owner),
          context({ subjectChurchIds: [memberOf] })
        )
        if (owner === memberOf) {
          expect(verdict.status).toBe('APPROVED')
        } else {
          expect(verdict).toEqual({ status: 'REJECTED', reason: 'OWNER_MISMATCH' })
        }
      }
    }
  })

  it('rejects a church code for someone in no church', () => {
    expect(
      validateDiscountCode(churchCandidate(CHURCH_A), context({ subjectChurchIds: [] }))
    ).toEqual({ status: 'REJECTED', reason: 'OWNER_MISMATCH' })
  })

  it('applies when the buyer belongs to several churches including the owner', () => {
    expect(
      validateDiscountCode(
        churchCandidate(CHURCH_A),
        context({ subjectChurchIds: [CHURCH_B, CHURCH_A] })
      ).status
    ).toBe('APPROVED')
  })

  it('rejects a church code with no owning church set', () => {
    expect(
      validateDiscountCode(churchCandidate(null), context({ subjectChurchIds: [CHURCH_A] }))
    ).toEqual({ status: 'REJECTED', reason: 'OWNER_MISMATCH' })
  })
})

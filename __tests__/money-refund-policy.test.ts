import {
  digitalRefundDeadline,
  digitalRefundHours,
  digitalRefundable,
  fullRefundCents,
  policyBindsPurchase,
  refundPolicyEffectiveAt,
} from '@/lib/money/refund-policy'

/**
 * Amendment M7: digital products are final 7 hours after purchase, a full
 * refund returns the price and not the transaction fee, and both bind only
 * purchases made on or after the policy's effective date -- the live page
 * promised 14 days, and a completed sale keeps the promise it was made under.
 */
const AFTER = new Date('2026-12-01T12:00:00Z')
const BEFORE = new Date('2026-10-01T12:00:00Z')

describe('the effective date', () => {
  it('defaults to midnight Eastern on 1 November 2026', () => {
    expect(refundPolicyEffectiveAt({} as never).toISOString()).toBe('2026-11-01T04:00:00.000Z')
  })

  it('takes a configured instant', () => {
    const env = { MONEY_REFUND_POLICY_EFFECTIVE_AT: '2027-01-15T00:00:00Z' } as never
    expect(refundPolicyEffectiveAt(env).toISOString()).toBe('2027-01-15T00:00:00.000Z')
  })

  it('falls back to the default rather than binding nothing', () => {
    for (const raw of ['', 'soon', 'next tuesday']) {
      expect(refundPolicyEffectiveAt({ MONEY_REFUND_POLICY_EFFECTIVE_AT: raw } as never).toISOString()).toBe(
        '2026-11-01T04:00:00.000Z'
      )
    }
  })

  it('binds a purchase on or after it, and not one before', () => {
    expect(policyBindsPurchase(AFTER)).toBe(true)
    expect(policyBindsPurchase(BEFORE)).toBe(false)
    expect(policyBindsPurchase(new Date('2026-11-01T04:00:00Z'))).toBe(true)
    expect(policyBindsPurchase(new Date('2026-11-01T03:59:59.999Z'))).toBe(false)
  })
})

describe('digitalRefundHours', () => {
  it('is 7 by default', () => {
    expect(digitalRefundHours({} as never)).toBe(7)
  })

  it('takes a configured figure and refuses nonsense', () => {
    expect(digitalRefundHours({ MONEY_DIGITAL_REFUND_HOURS: '24' } as never)).toBe(24)
    expect(digitalRefundHours({ MONEY_DIGITAL_REFUND_HOURS: '0' } as never)).toBe(0)
    for (const raw of ['', '721', '-1', '7.5', 'seven']) {
      expect(digitalRefundHours({ MONEY_DIGITAL_REFUND_HOURS: raw } as never)).toBe(7)
    }
  })

  it('puts the deadline 7 hours after the purchase', () => {
    expect(digitalRefundDeadline(new Date('2026-12-01T09:00:00Z')).toISOString()).toBe('2026-12-01T16:00:00.000Z')
  })
})

describe('digitalRefundable', () => {
  const purchasedAt = new Date('2026-12-01T09:00:00Z')

  it('allows a refund inside the 7 hours', () => {
    const v = digitalRefundable({ purchasedAt, now: new Date('2026-12-01T15:59:59Z') })
    expect(v.outcome).toBe('allowed')
  })

  it('is final at exactly 7 hours, not a millisecond later', () => {
    expect(digitalRefundable({ purchasedAt, now: new Date('2026-12-01T16:00:00Z') }).outcome).toBe('final')
    expect(digitalRefundable({ purchasedAt, now: new Date('2026-12-01T15:59:59.999Z') }).outcome).toBe('allowed')
  })

  it('names the deadline either way, so a buyer can be told the hour', () => {
    for (const now of [new Date('2026-12-01T10:00:00Z'), new Date('2026-12-02T10:00:00Z')]) {
      const v = digitalRefundable({ purchasedAt, now })
      expect(v.outcome === 'allowed' || v.outcome === 'final').toBe(true)
      if (v.outcome !== 'earlier-policy') expect(v.finalAt.toISOString()).toBe('2026-12-01T16:00:00.000Z')
    }
  })

  /**
   * The case that keeps this defensible. A purchase made under the 14-day
   * promise is not answered with 7 hours, and not answered at all: the caller
   * has to apply the terms that purchase was made under.
   */
  it('refuses to answer for a purchase made before the policy took effect', () => {
    const v = digitalRefundable({ purchasedAt: BEFORE, now: AFTER })
    expect(v.outcome).toBe('earlier-policy')
    if (v.outcome === 'earlier-policy') expect(v.effectiveAt.toISOString()).toBe('2026-11-01T04:00:00.000Z')
  })
})

describe('fullRefundCents', () => {
  it('returns the price and keeps the transaction fee', () => {
    // The owner's own example: $35 plus the fee in, $35 back.
    expect(fullRefundCents({ priceCents: 3_500, transactionFeeCents: 712 })).toEqual({
      refundCents: 3_500,
      retainedFeeCents: 712,
    })
  })

  it('never returns more than the price or a negative figure', () => {
    expect(fullRefundCents({ priceCents: 0, transactionFeeCents: 500 })).toEqual({ refundCents: 0, retainedFeeCents: 500 })
    expect(fullRefundCents({ priceCents: -100, transactionFeeCents: -5 })).toEqual({ refundCents: 0, retainedFeeCents: 0 })
  })

  it('works in whole cents', () => {
    expect(fullRefundCents({ priceCents: 3_500.9, transactionFeeCents: 712.9 })).toEqual({
      refundCents: 3_500,
      retainedFeeCents: 712,
    })
  })
})

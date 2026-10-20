import {
  RefundOutsideBandError,
  assertSettlementBps,
  describeBand,
  isInRefundBand,
  refundBandCeilingBps,
  refundBandFloorBps,
} from '@/lib/money/refund-band'

/**
 * The refund band (amendment M1): where a seller attended the work and has
 * evidence they followed the buyer's instructions, the buyer is refunded 30%
 * to 80% and the seller keeps 70% down to 20%. The floor protects the buyer
 * from a seller who settles at nothing; the ceiling protects the seller from a
 * buyer who threatens a review for everything.
 */
describe('the band bounds', () => {
  it('defaults to a 30% floor and an 80% ceiling', () => {
    expect(refundBandFloorBps({} as never)).toBe(3_000)
    expect(refundBandCeilingBps({} as never)).toBe(8_000)
  })

  it('takes both bounds from the environment', () => {
    const env = { MONEY_REFUND_BAND_FLOOR_BPS: '2500', MONEY_REFUND_BAND_CEILING_BPS: '7500' } as never
    expect(refundBandFloorBps(env)).toBe(2_500)
    expect(refundBandCeilingBps(env)).toBe(7_500)
  })

  it('falls back to the default for a value that is not an integer in range', () => {
    for (const raw of ['', 'half', '30%', '-1', '10001', '3000.5']) {
      const env = { MONEY_REFUND_BAND_FLOOR_BPS: raw } as never
      expect(refundBandFloorBps(env)).toBe(3_000)
    }
  })

  it('falls back to BOTH defaults when the configured floor is above the ceiling', () => {
    // An inverted band would refuse every figure, including the policy's own,
    // and leave no refund settleable at all. Half a band is worse than none.
    const env = { MONEY_REFUND_BAND_FLOOR_BPS: '9000', MONEY_REFUND_BAND_CEILING_BPS: '4000' } as never
    expect(refundBandFloorBps(env)).toBe(3_000)
    expect(refundBandCeilingBps(env)).toBe(8_000)
  })

  it('allows a band of one figure, where floor equals ceiling', () => {
    const env = { MONEY_REFUND_BAND_FLOOR_BPS: '5000', MONEY_REFUND_BAND_CEILING_BPS: '5000' } as never
    expect(refundBandFloorBps(env)).toBe(5_000)
    expect(refundBandCeilingBps(env)).toBe(5_000)
    expect(isInRefundBand(5_000, env)).toBe(true)
    expect(isInRefundBand(4_999, env)).toBe(false)
  })
})

describe('isInRefundBand', () => {
  it('includes both edges', () => {
    expect(isInRefundBand(3_000)).toBe(true)
    expect(isInRefundBand(8_000)).toBe(true)
  })

  it('excludes everything outside them, including the two extremes', () => {
    for (const bps of [0, 1, 2_999, 8_001, 9_999, 10_000]) {
      expect(isInRefundBand(bps)).toBe(false)
    }
  })

  it('refuses a figure that is not a whole basis point', () => {
    expect(isInRefundBand(3_500.5)).toBe(false)
    expect(isInRefundBand(Number.NaN)).toBe(false)
  })
})

describe('assertSettlementBps', () => {
  it('accepts a figure inside the band', () => {
    for (const bps of [3_000, 4_000, 5_000, 8_000]) {
      expect(() => assertSettlementBps(bps)).not.toThrow()
    }
  })

  it('accepts the two outcomes the policy names outside the band', () => {
    // Nothing back, because the work was completed to the agreed instructions
    // and the buyer changed their mind; everything back, because the seller
    // ignored the instructions or attended under 40% of the task. Neither is a
    // point in the band: they are the other two rows of the table.
    expect(() => assertSettlementBps(0)).not.toThrow()
    expect(() => assertSettlementBps(10_000)).not.toThrow()
  })

  it('refuses a figure between nothing and the floor', () => {
    expect(() => assertSettlementBps(2_999)).toThrow(RefundOutsideBandError)
    expect(() => assertSettlementBps(1)).toThrow(RefundOutsideBandError)
  })

  it('refuses a figure between the ceiling and everything', () => {
    expect(() => assertSettlementBps(8_001)).toThrow(RefundOutsideBandError)
    expect(() => assertSettlementBps(9_999)).toThrow(RefundOutsideBandError)
  })

  it('says what is allowed, in percentages, so the refusal can be shown to a party', () => {
    try {
      assertSettlementBps(9_000)
      throw new Error('expected a refusal')
    } catch (err) {
      expect(err).toBeInstanceOf(RefundOutsideBandError)
      const message = (err as Error).message
      expect(message).toContain('30%')
      expect(message).toContain('80%')
      expect(message).toContain('90%')
    }
  })

  it('refuses anything that is not a whole basis point from 0 to 10000', () => {
    for (const bps of [-1, 10_001, 4_000.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => assertSettlementBps(bps)).toThrow()
    }
  })

  it('follows the configured band', () => {
    const env = { MONEY_REFUND_BAND_FLOOR_BPS: '2000', MONEY_REFUND_BAND_CEILING_BPS: '9000' } as never
    expect(() => assertSettlementBps(2_000, env)).not.toThrow()
    expect(() => assertSettlementBps(9_000, env)).not.toThrow()
    expect(() => assertSettlementBps(1_999, env)).toThrow(RefundOutsideBandError)
  })
})

describe('describeBand', () => {
  it('states both sides of the same figure, because both parties read it', () => {
    expect(describeBand()).toBe('a refund of 30% to 80%, so the seller keeps 70% down to 20%')
  })
})

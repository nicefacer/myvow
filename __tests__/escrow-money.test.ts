import {
  splitFee,
  splitRefund,
  settleProcessorFee,
  apportionFee,
  DEFAULT_PLATFORM_FEE_BPS,
} from '@/lib/escrow/money'

describe('splitFee', () => {
  it('splits a round amount at the default rate', () => {
    expect(splitFee(20000, DEFAULT_PLATFORM_FEE_BPS)).toEqual({
      platformTakeCents: 3400,
      counselorPayoutCents: 16600,
    })
  })

  it('never loses or invents a cent', () => {
    for (let net = 0; net <= 2000; net++) {
      for (const bps of [0, 1, 999, 1700, 3333, 10000]) {
        const { platformTakeCents, counselorPayoutCents } = splitFee(net, bps)
        expect(platformTakeCents + counselorPayoutCents).toBe(net)
        expect(platformTakeCents).toBeGreaterThanOrEqual(0)
        expect(counselorPayoutCents).toBeGreaterThanOrEqual(0)
      }
    }
  })

  it('gives the counselor the rounding remainder', () => {
    // 1 cent at 17% is 0.17c: the platform floors to 0, counselor keeps it.
    expect(splitFee(1, 1700)).toEqual({ platformTakeCents: 0, counselorPayoutCents: 1 })
  })

  it('handles a zero-value booking', () => {
    expect(splitFee(0, 1700)).toEqual({ platformTakeCents: 0, counselorPayoutCents: 0 })
  })

  it('handles a 100% fee', () => {
    expect(splitFee(5000, 10000)).toEqual({ platformTakeCents: 5000, counselorPayoutCents: 0 })
  })

  it('rejects a nonsensical rate', () => {
    expect(() => splitFee(100, -1)).toThrow()
    expect(() => splitFee(100, 10001)).toThrow()
  })

  it('rejects non-integer money', () => {
    expect(() => splitFee(100.5, 1700)).toThrow()
  })
})

describe('splitRefund', () => {
  const booking = { grossCents: 20000, platformTakeCents: 3400, counselorPayoutCents: 16600 }

  it('splits a 50% refund proportionally', () => {
    expect(splitRefund({ ...booking, refundBps: 5000 })).toEqual({
      clientRefundCents: 10000,
      platformGivebackCents: 1700,
      counselorGivebackCents: 8300,
    })
  })

  it('a full refund returns everything and leaves nobody holding anything', () => {
    expect(splitRefund({ ...booking, refundBps: 10000 })).toEqual({
      clientRefundCents: 20000,
      platformGivebackCents: 3400,
      counselorGivebackCents: 16600,
    })
  })

  it('the givebacks always sum to the client refund', () => {
    for (const refundBps of [1, 250, 3333, 5000, 6999, 7000, 10000]) {
      const r = splitRefund({ ...booking, refundBps })
      expect(r.platformGivebackCents + r.counselorGivebackCents).toBe(r.clientRefundCents)
    }
  })

  it('never gives back more than was taken', () => {
    for (let refundBps = 0; refundBps <= 10000; refundBps += 7) {
      const r = splitRefund({ ...booking, refundBps })
      expect(r.platformGivebackCents).toBeLessThanOrEqual(booking.platformTakeCents)
      expect(r.counselorGivebackCents).toBeLessThanOrEqual(booking.counselorPayoutCents)
    }
  })

  it('rejects a refund rate outside 0..10000', () => {
    expect(() => splitRefund({ ...booking, refundBps: 10001 })).toThrow()
  })
})

/**
 * The marketplace fee is 17% platform take PLUS the processor's actual fee,
 * both deducted from the counselor. splitFee is the take; these pin the rest.
 */
describe('settleProcessorFee', () => {
  it('pays $79.80 on $100.00 with a $3.20 fee: 1700 / 320 / 7980', () => {
    const take = splitFee(10_000, DEFAULT_PLATFORM_FEE_BPS)
    const settled = settleProcessorFee({
      counselorRetainedCents: take.counselorPayoutCents,
      processorFeeCents: 320,
      refundBps: 0,
    })
    expect(take.platformTakeCents).toBe(1700)
    expect(settled).toEqual({
      counselorProcessorFeeCents: 320,
      platformProcessorFeeCents: 0,
      counselorPayoutCents: 7980,
    })
    expect(take.platformTakeCents + settled.counselorProcessorFeeCents + settled.counselorPayoutCents).toBe(
      10_000
    )
  })

  it.each([
    // gross, fee, take, counselor fee, payout
    [1, 0, 0, 0, 1],
    [99, 33, 16, 33, 50],
    [333, 40, 56, 40, 237],
    [9_999, 320, 1_699, 320, 7_980],
    [10_001, 320, 1_700, 320, 7_981],
    [12_345, 388, 2_098, 388, 9_859],
    [1_234_567, 35_833, 209_876, 35_833, 988_858],
  ])('%i cents with a %i fee sums exactly to the gross', (gross, fee, take, cFee, payout) => {
    const t = splitFee(gross, 1700)
    const s = settleProcessorFee({ counselorRetainedCents: t.counselorPayoutCents, processorFeeCents: fee, refundBps: 0 })
    expect(t.platformTakeCents).toBe(take)
    expect(s.counselorProcessorFeeCents).toBe(cFee)
    expect(s.counselorPayoutCents).toBe(payout)
    expect(take + cFee + payout).toBe(gross)
  })

  it('floors the payout at zero when the fee exceeds the share; the platform bears the excess', () => {
    // 30 cents: take 5, share 25. A 31-cent fee cannot all come out of 25.
    const t = splitFee(30, 1700)
    const s = settleProcessorFee({ counselorRetainedCents: t.counselorPayoutCents, processorFeeCents: 31, refundBps: 0 })
    expect(s).toEqual({ counselorProcessorFeeCents: 25, platformProcessorFeeCents: 6, counselorPayoutCents: 0 })
  })

  it('on a partial refund, the counselor bears the fee only on the part not refunded', () => {
    // 50% of $100: counselor keeps 8300 - 4150 = 4150 and bears half the fee.
    const refund = splitRefund({ grossCents: 10_000, platformTakeCents: 1700, counselorPayoutCents: 8300, refundBps: 5000 })
    const s = settleProcessorFee({
      counselorRetainedCents: 8300 - refund.counselorGivebackCents,
      processorFeeCents: 320,
      refundBps: 5000,
    })
    expect(refund.clientRefundCents).toBe(5000)
    expect(s).toEqual({ counselorProcessorFeeCents: 160, platformProcessorFeeCents: 160, counselorPayoutCents: 3990 })
  })

  it('on a full refund, the counselor bears none of the fee and the platform bears all of it', () => {
    const s = settleProcessorFee({ counselorRetainedCents: 0, processorFeeCents: 320, refundBps: 10_000 })
    expect(s).toEqual({ counselorProcessorFeeCents: 0, platformProcessorFeeCents: 320, counselorPayoutCents: 0 })
  })

  it('an odd fee rounds the platform portion down, like splitRefund', () => {
    // 321 * 30% = 96.3 -> the platform bears 96, the counselor 225.
    const s = settleProcessorFee({ counselorRetainedCents: 5000, processorFeeCents: 321, refundBps: 3000 })
    expect(s.platformProcessorFeeCents).toBe(96)
    expect(s.counselorProcessorFeeCents).toBe(225)
  })

  it('conserves every cent across amounts, fees and refund shares', () => {
    const broken: string[] = []
    for (const refundBps of [0, 1, 2500, 5000, 7000, 9999, 10_000]) {
      for (const fee of [0, 1, 30, 320, 999]) {
        for (let retained = 0; retained <= 2000; retained += 7) {
          const s = settleProcessorFee({ counselorRetainedCents: retained, processorFeeCents: fee, refundBps })
          if (
            s.counselorProcessorFeeCents + s.platformProcessorFeeCents !== fee ||
            s.counselorPayoutCents + s.counselorProcessorFeeCents !== retained ||
            s.counselorPayoutCents < 0 ||
            s.counselorProcessorFeeCents < 0 ||
            s.platformProcessorFeeCents < 0
          ) {
            broken.push(`${retained}/${fee}@${refundBps}`)
          }
        }
      }
    }
    expect(broken).toEqual([])
  })

  it('rejects non-integer and negative inputs', () => {
    expect(() => settleProcessorFee({ counselorRetainedCents: 100, processorFeeCents: 3.2, refundBps: 0 })).toThrow()
    expect(() => settleProcessorFee({ counselorRetainedCents: 100, processorFeeCents: -1, refundBps: 0 })).toThrow()
    expect(() => settleProcessorFee({ counselorRetainedCents: -1, processorFeeCents: 1, refundBps: 0 })).toThrow()
    expect(() => settleProcessorFee({ counselorRetainedCents: 1, processorFeeCents: 1, refundBps: 10_001 })).toThrow()
  })
})

describe('apportionFee', () => {
  it('divides one charge fee across package sessions and sums exactly', () => {
    expect(apportionFee(320, [3333, 3333, 3334])).toEqual([106, 106, 108])
    expect(apportionFee(320, [10_000])).toEqual([320])
  })

  it('always sums to the fee and never goes negative', () => {
    const broken: string[] = []
    for (const fee of [0, 1, 7, 320, 1001]) {
      for (const parts of [[1, 1, 1], [0, 5, 0], [9999, 1], [3333, 3333, 3334], [1, 2, 3, 4, 5, 6, 7]]) {
        const shares = apportionFee(fee, parts)
        if (shares.reduce((a, b) => a + b, 0) !== fee || shares.some((x) => x < 0 || !Number.isInteger(x))) {
          broken.push(`${fee}:${parts.join(',')}`)
        }
      }
    }
    expect(broken).toEqual([])
    expect(apportionFee(5, [0, 0])).toEqual([0, 5])
  })

  it('rejects an empty list and fractional input', () => {
    expect(() => apportionFee(5, [])).toThrow()
    expect(() => apportionFee(5.5, [1])).toThrow()
    expect(() => apportionFee(5, [1.5])).toThrow()
  })
})

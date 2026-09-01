import { splitFee, splitRefund, DEFAULT_PLATFORM_FEE_BPS } from '@/lib/escrow/money'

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

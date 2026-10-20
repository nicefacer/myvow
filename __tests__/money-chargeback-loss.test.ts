import {
  apportionLoss,
  chargebackLossCents,
  disputeFeeCents,
  lossBorneBy,
} from '@/lib/money/chargeback-loss'

/**
 * Amendment M2: a seller bears the exact amount MyVow was debited -- the
 * amount the network pulled plus the dispute fee -- and not merely their own
 * share of the sale.
 */
describe('disputeFeeCents', () => {
  it('defaults to the US figure of $15', () => {
    expect(disputeFeeCents({} as never)).toBe(1_500)
  })

  it('takes a configured figure', () => {
    expect(disputeFeeCents({ MONEY_DISPUTE_FEE_CENTS: '2000' } as never)).toBe(2_000)
    expect(disputeFeeCents({ MONEY_DISPUTE_FEE_CENTS: '0' } as never)).toBe(0)
  })

  it('falls back to the default for anything that is not a whole fee in range', () => {
    for (const raw of ['', 'fifteen', '15.00', '-1', '10001', '1500abc']) {
      expect(disputeFeeCents({ MONEY_DISPUTE_FEE_CENTS: raw } as never)).toBe(1_500)
    }
  })
})

describe('chargebackLossCents', () => {
  it('is what the network pulled plus the dispute fee', () => {
    expect(chargebackLossCents(5_000, {} as never)).toBe(6_500)
  })

  it('counts one fee however small the sale, which is the point of the rule', () => {
    // A $5 sale disputed in full costs MyVow $20, and under M2 the seller
    // bears all of it -- more than they ever earned on the sale.
    expect(chargebackLossCents(500, {} as never)).toBe(2_000)
  })

  it('refuses an amount that is not a positive whole number of cents', () => {
    for (const bad of [0, -1, 1.5, Number.NaN]) {
      expect(() => chargebackLossCents(bad, {} as never)).toThrow()
    }
  })
})

describe('apportionLoss', () => {
  it('gives a single seller the whole loss', () => {
    expect(apportionLoss([5_000], 6_500)).toEqual([6_500])
  })

  it('divides between sellers by the value each sold', () => {
    // 2000 and 6000 of an order whose lines total 8000: one quarter and three
    // quarters of a 9500 loss.
    expect(apportionLoss([2_000, 6_000], 9_500)).toEqual([2_375, 7_125])
  })

  it('leaves MyVow its own lines share, so no seller pays for MyVow goods', () => {
    // Lines: a seller's 2000, MyVow's 8000. The seller bears a fifth.
    const [sellerShare, platformShare] = apportionLoss([2_000, 8_000], 10_000)
    expect(sellerShare).toBe(2_000)
    expect(platformShare).toBe(8_000)
  })

  it('charges nothing for a part whose value was already refunded', () => {
    expect(apportionLoss([0, 5_000], 6_500)).toEqual([0, 6_500])
  })

  it('charges nobody when every part was refunded', () => {
    expect(apportionLoss([0, 0], 6_500)).toEqual([0, 0])
  })

  it('never apportions more than the loss', () => {
    for (const weights of [[1], [1, 1, 1], [7, 11, 13], [999, 1]]) {
      const shares = apportionLoss(weights, 1_234)
      expect(shares.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(1_234)
    }
  })

  it('treats a negative weight as nothing rather than a credit', () => {
    expect(apportionLoss([-500, 5_000], 6_500)).toEqual([0, 6_500])
  })
})

describe('lossBorneBy', () => {
  it('is the apportioned loss when the amount pulled fits the charge', () => {
    expect(lossBorneBy([5_000], 6_500, 5_000, {} as never)).toEqual([6_500])
    expect(lossBorneBy([2_000, 6_000], 9_500, 8_000, {} as never)).toEqual([2_375, 7_125])
  })

  /**
   * The charge is larger than the lines add up to, because MyVow's commission,
   * the processor fee and the tax ride on top of them and the network pulls
   * all of it. Capping at the lines would hand the seller back the part of the
   * loss that is MyVow's fee -- exactly what amendment M2 reverses.
   */
  it('lets the loss exceed the lines, up to the charge the buyer actually paid', () => {
    // A 5000 line in a 5181 charge, disputed in full: 5181 plus the fee.
    expect(lossBorneBy([5_000], 5_181 + 1_500, 5_181, {} as never)).toEqual([6_681])
  })

  /**
   * A card network cannot pull back more than it took. An amount above the
   * charge is therefore a wrong figure, and without this cap one bad number in
   * a webhook could debit a seller any amount at all.
   */
  it('caps a disputed amount larger than the charge at the charge plus the fee', () => {
    expect(lossBorneBy([10_000], 30_000 + 1_500, 10_000, {} as never)).toEqual([11_500])
    expect(lossBorneBy([400, 600], 100_000, 1_000, {} as never)).toEqual([1_000, 1_500])
  })

  it('falls back to the lines where the charge was never recorded', () => {
    expect(lossBorneBy([10_000], 30_000 + 1_500, 0, {} as never)).toEqual([11_500])
  })

  it('still charges nothing for a part already given back', () => {
    expect(lossBorneBy([0, 5_000], 6_500, 5_000, {} as never)).toEqual([0, 6_500])
    expect(lossBorneBy([0], 6_500, 5_000, {} as never)).toEqual([0])
  })
})

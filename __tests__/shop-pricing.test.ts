/**
 * Model A arithmetic (Slice 23): the buyer pays price + admin fee +
 * processing; the seller gets the price; a refund returns the price only.
 */
import {
  adminFeePerUnit,
  displayPriceCents,
  processingFee,
  processingRate,
  quote,
  refundableCents,
  toCents,
  DEFAULT_PROCESSING_RATE as RATE,
} from '@/lib/shop/pricing'

const env = (vars: Record<string, string>) => vars as unknown as NodeJS.ProcessEnv

describe('adminFeePerUnit', () => {
  it('a percentage is basis points of the price; a flat fee is cents per unit', () => {
    expect(adminFeePerUnit(2_000, { kind: 'PERCENT', amount: 1_000 })).toBe(200)
    expect(adminFeePerUnit(1_999, { kind: 'PERCENT', amount: 500 })).toBe(100)
    expect(adminFeePerUnit(2_000, { kind: 'FLAT', amount: 150 })).toBe(150)
  })
  it('no fee set, or a free product, charges nothing', () => {
    expect(adminFeePerUnit(2_000, null)).toBe(0)
    expect(adminFeePerUnit(0, { kind: 'FLAT', amount: 150 })).toBe(0)
  })
})

describe('processingFee (grossed up)', () => {
  it('REGRESSION: after Stripe takes its published cut, MyVow still holds the whole base', () => {
    for (const base of [100, 999, 2_000, 12_345, 100_000]) {
      const charge = base + processingFee(base, RATE)
      const stripeTakes = Math.round((charge * RATE.percentBps) / 10_000) + RATE.fixedCents
      expect(charge - stripeTakes).toBeGreaterThanOrEqual(base)
      // ...and the buyer is not overcharged by more than a cent of rounding.
      expect(charge - stripeTakes - base).toBeLessThanOrEqual(1)
    }
  })
  it('nothing to charge, nothing to process', () => {
    expect(processingFee(0, RATE)).toBe(0)
  })
})

describe('quote', () => {
  const fee = { kind: 'PERCENT' as const, amount: 1_000 } // 10%

  it('REGRESSION: the seller line carries exactly the product price; fees sit on top', () => {
    const q = quote(
      [
        { productId: 'a', sellerUserId: 'seller-1', unitPriceCents: 2_000, quantity: 2, shippingPerUnitCents: 0 },
        { productId: 'b', sellerUserId: null, unitPriceCents: 1_500, quantity: 1, shippingPerUnitCents: 500 },
      ],
      fee,
      RATE
    )
    expect(q.lines[0]).toMatchObject({ productCents: 4_000, adminFeeCents: 400, shippingCents: 0 })
    expect(q.lines[1]).toMatchObject({ productCents: 1_500, adminFeeCents: 150, shippingCents: 500 })
    expect(q.productsCents).toBe(5_500)
    expect(q.shippingCents).toBe(500)
    expect(q.adminFeeCents).toBe(550)
    expect(q.processingFeeCents).toBe(processingFee(6_550, RATE))
    expect(q.transactionFeesCents).toBe(550 + q.processingFeeCents)
    expect(q.totalCents).toBe(5_500 + 500 + 550 + q.processingFeeCents)
  })

  it('charges the fixed processing part once per cart, not once per line', () => {
    const one = quote([{ productId: 'a', sellerUserId: null, unitPriceCents: 1_000, quantity: 1, shippingPerUnitCents: 0 }], null, RATE)
    const two = quote(
      [
        { productId: 'a', sellerUserId: null, unitPriceCents: 1_000, quantity: 1, shippingPerUnitCents: 0 },
        { productId: 'b', sellerUserId: null, unitPriceCents: 1_000, quantity: 1, shippingPerUnitCents: 0 },
      ],
      null,
      RATE
    )
    expect(two.processingFeeCents).toBeLessThan(2 * one.processingFeeCents)
  })
})

describe('displayPriceCents', () => {
  it('is the product price plus transaction fees for one unit bought alone', () => {
    const fee = { kind: 'FLAT' as const, amount: 200 }
    const q = quote([{ productId: 'a', sellerUserId: 's', unitPriceCents: 2_500, quantity: 1, shippingPerUnitCents: 0 }], fee, RATE)
    expect(displayPriceCents(2_500, fee, RATE)).toBe(q.totalCents)
    expect(displayPriceCents(2_500, fee, RATE)).toBeGreaterThan(2_500 + 200)
  })
})

describe('refunds and helpers', () => {
  it('REGRESSION: a refund returns the product price only, and never twice', () => {
    expect(refundableCents({ unitPriceCents: 2_000, quantity: 2, refundedCents: 0 })).toBe(4_000)
    expect(refundableCents({ unitPriceCents: 2_000, quantity: 2, refundedCents: 4_000 })).toBe(0)
  })
  it('toCents reads Decimals, numbers and strings', () => {
    expect(toCents('19.99')).toBe(1_999)
    expect(toCents(19.99)).toBe(1_999)
    expect(toCents({ toString: () => '5.10' })).toBe(510)
    expect(toCents('nonsense')).toBe(0)
  })
  it('the processing rate is overridable and refuses nonsense', () => {
    expect(processingRate(env({}))).toEqual(RATE)
    expect(processingRate(env({ SHOP_PROCESSING_PERCENT_BPS: '340', SHOP_PROCESSING_FIXED_CENTS: '20' }))).toEqual({ percentBps: 340, fixedCents: 20 })
    expect(processingRate(env({ SHOP_PROCESSING_PERCENT_BPS: '-5' }))).toEqual(RATE)
  })
})

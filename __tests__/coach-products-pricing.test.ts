import {
  discountActive,
  effectivePriceCents,
  fromPriceCents,
  orderPackages,
  formatPriceCents,
  type PackagePricing,
} from '@/lib/coach-products/pricing'
import { isDeliveryMethod, isProductType, isDigitalProductType } from '@/lib/coach-products/enums'

const pkg = (over: Partial<PackagePricing> = {}): PackagePricing => ({
  tier: 'BASIC',
  priceCents: 5000,
  ...over,
})

describe('discountActive', () => {
  const now = new Date('2026-09-28T00:00:00Z')

  it('is false with no percent', () => {
    expect(discountActive(pkg(), now)).toBe(false)
    expect(discountActive(pkg({ discountPercent: 0 }), now)).toBe(false)
  })

  it('is true with a percent and no end date', () => {
    expect(discountActive(pkg({ discountPercent: 20 }), now)).toBe(true)
  })

  it('is true when the end date is in the future', () => {
    expect(
      discountActive(pkg({ discountPercent: 20, discountEndsAt: new Date('2026-10-01') }), now)
    ).toBe(true)
  })

  it('is false when the end date has passed', () => {
    expect(
      discountActive(pkg({ discountPercent: 20, discountEndsAt: new Date('2026-09-01') }), now)
    ).toBe(false)
  })
})

describe('effectivePriceCents', () => {
  it('is the asking price, never the original', () => {
    expect(effectivePriceCents(pkg({ priceCents: 7500, originalPriceCents: 10000 }))).toBe(7500)
  })

  it('never goes negative and rounds to whole cents', () => {
    expect(effectivePriceCents(pkg({ priceCents: -10 }))).toBe(0)
    expect(effectivePriceCents(pkg({ priceCents: 999.6 }))).toBe(1000)
  })
})

describe('fromPriceCents', () => {
  it('returns null with no packages', () => {
    expect(fromPriceCents([])).toBeNull()
  })

  it('picks the lowest effective price', () => {
    expect(
      fromPriceCents([
        pkg({ tier: 'PREMIUM', priceCents: 15000 }),
        pkg({ tier: 'BASIC', priceCents: 5000 }),
        pkg({ tier: 'STANDARD', priceCents: 9000 }),
      ])
    ).toBe(5000)
  })
})

describe('orderPackages', () => {
  it('orders BASIC, STANDARD, PREMIUM regardless of input order', () => {
    const ordered = orderPackages([
      { tier: 'PREMIUM' as const },
      { tier: 'BASIC' as const },
      { tier: 'STANDARD' as const },
    ])
    expect(ordered.map((p) => p.tier)).toEqual(['BASIC', 'STANDARD', 'PREMIUM'])
  })
})

describe('formatPriceCents', () => {
  it('formats USD minor units', () => {
    expect(formatPriceCents(7500, 'USD')).toBe('$75.00')
  })

  it('falls back for an unknown currency', () => {
    expect(formatPriceCents(7500, 'NOTREAL')).toBe('$75.00')
  })
})

describe('enums', () => {
  it('validates delivery methods', () => {
    expect(isDeliveryMethod('ZOOM')).toBe(true)
    expect(isDeliveryMethod('CARRIER_PIGEON')).toBe(false)
    expect(isDeliveryMethod(42)).toBe(false)
  })

  it('validates product types', () => {
    expect(isProductType('ONE_ON_ONE')).toBe(true)
    expect(isProductType('nope')).toBe(false)
  })

  it('knows digital types hide the calendar', () => {
    expect(isDigitalProductType('COURSE')).toBe(true)
    expect(isDigitalProductType('WORKBOOK')).toBe(true)
    expect(isDigitalProductType('ONE_ON_ONE')).toBe(false)
  })
})

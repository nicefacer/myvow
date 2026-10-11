import { serviceLabel, servicePrice } from '@/lib/coach-directory'

describe('servicePrice', () => {
  it('REGRESSION: formats from priceCents, not the deprecated price Decimal', () => {
    // toListing read `service.price`, whose schema comment says
    // "@deprecated read priceCents instead" and which is NULLABLE, while
    // priceCents is non-null with @default(0). Every service a coach creates
    // sets priceCents only, so reading `price` rendered broken money on the
    // public storefront.
    expect(servicePrice({ priceCents: 12000, currency: 'USD' })).toBe('$120.00')
  })

  it('formats a zero price without crashing', () => {
    expect(servicePrice({ priceCents: 0, currency: 'USD' })).toBe('$0.00')
  })

  it('respects the currency', () => {
    expect(servicePrice({ priceCents: 450000, currency: 'NGN' })).toContain('4,500.00')
  })

  it('REGRESSION: a malformed currency code falls back instead of throwing', () => {
    // Intl.NumberFormat throws RangeError on a currency code it does not
    // recognise. servicePrice runs inside getCoaches's try block, so that
    // throw was swallowed and the WHOLE marketplace returned an empty list --
    // and the storefront 404'd -- with no signal. formatMoney already guards
    // the identical call.
    expect(servicePrice({ priceCents: 12000, currency: 'US$' })).toBe('$120.00')
  })
})

describe('serviceLabel', () => {
  it('prefers the coach own words', () => {
    expect(serviceLabel({ durationLabel: '3 hours', durationMinutes: 180 })).toBe('3 hours')
  })

  it('REGRESSION: a cadence has no durationMinutes and must still render', () => {
    // "Between-session support / Weekly / $45" is a RETAINER: no duration at
    // all. The derived "<n> min" produced an empty string for it.
    expect(serviceLabel({ durationLabel: 'Weekly', durationMinutes: null })).toBe('Weekly')
  })

  it('falls back to minutes when no label is set', () => {
    expect(serviceLabel({ durationLabel: null, durationMinutes: 60 })).toBe('60 min')
  })

  it('returns an empty string when there is nothing to say', () => {
    expect(serviceLabel({ durationLabel: null, durationMinutes: null })).toBe('')
  })

  it('ignores a blank label rather than rendering whitespace', () => {
    expect(serviceLabel({ durationLabel: '   ', durationMinutes: 90 })).toBe('90 min')
  })
})

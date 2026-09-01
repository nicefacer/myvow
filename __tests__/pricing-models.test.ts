import { resolveBookingPrice, type PricedService } from '@/lib/pricing/models'

const fixed: PricedService = {
  pricingModel: 'FIXED',
  priceCents: 20000,
  minPriceCents: null,
  maxPriceCents: null,
}

const sliding: PricedService = {
  pricingModel: 'SLIDING_SCALE',
  priceCents: 15000,
  minPriceCents: 8000,
  maxPriceCents: 25000,
}

const intro: PricedService = {
  pricingModel: 'INTRO',
  priceCents: 0,
  minPriceCents: null,
  maxPriceCents: null,
}

describe('FIXED', () => {
  it('uses the listed price and ignores a chosen amount', () => {
    expect(resolveBookingPrice(fixed, null)).toEqual({ status: 'OK', grossCents: 20000 })
    expect(resolveBookingPrice(fixed, 100)).toEqual({ status: 'OK', grossCents: 20000 })
  })
})

describe('SLIDING_SCALE', () => {
  it('accepts an amount inside the range', () => {
    expect(resolveBookingPrice(sliding, 12000)).toEqual({ status: 'OK', grossCents: 12000 })
  })

  it('accepts exactly the minimum and exactly the maximum', () => {
    expect(resolveBookingPrice(sliding, 8000)).toEqual({ status: 'OK', grossCents: 8000 })
    expect(resolveBookingPrice(sliding, 25000)).toEqual({ status: 'OK', grossCents: 25000 })
  })

  // Rejected, never clamped. Silently raising what somebody pays is worse
  // than an error, especially for a client choosing what they can afford.
  it('REJECTS below the minimum rather than clamping', () => {
    expect(resolveBookingPrice(sliding, 7999)).toEqual({
      status: 'REJECTED',
      reason: 'BELOW_MINIMUM',
    })
  })

  it('rejects above the maximum', () => {
    expect(resolveBookingPrice(sliding, 25001)).toEqual({
      status: 'REJECTED',
      reason: 'ABOVE_MAXIMUM',
    })
  })

  it('requires the client to choose', () => {
    expect(resolveBookingPrice(sliding, null)).toEqual({
      status: 'REJECTED',
      reason: 'AMOUNT_NOT_ALLOWED',
    })
  })

  it('rejects a non-integer or negative amount', () => {
    expect(resolveBookingPrice(sliding, 12000.5).status).toBe('REJECTED')
    expect(resolveBookingPrice(sliding, -1).status).toBe('REJECTED')
  })

  it('rejects a service whose range is back to front', () => {
    const broken: PricedService = { ...sliding, minPriceCents: 25000, maxPriceCents: 8000 }
    expect(resolveBookingPrice(broken, 12000)).toEqual({
      status: 'REJECTED',
      reason: 'RANGE_INVALID',
    })
  })

  it('rejects a sliding-scale service with no range set', () => {
    const broken: PricedService = { ...sliding, minPriceCents: null, maxPriceCents: null }
    expect(resolveBookingPrice(broken, 12000)).toEqual({
      status: 'REJECTED',
      reason: 'RANGE_INVALID',
    })
  })
})

describe('INTRO', () => {
  it('is free when priced at zero', () => {
    expect(resolveBookingPrice(intro, null)).toEqual({ status: 'OK', grossCents: 0 })
  })

  it('can be a reduced rather than free rate', () => {
    expect(resolveBookingPrice({ ...intro, priceCents: 2500 }, null)).toEqual({
      status: 'OK',
      grossCents: 2500,
    })
  })

  it('ignores a chosen amount', () => {
    expect(resolveBookingPrice(intro, 9999)).toEqual({ status: 'OK', grossCents: 0 })
  })
})

// Packages and retainers have their own purchase routes. Sent through the
// single-session booking path, a package would charge its entire total for
// one meeting -- so the resolver refuses rather than guessing.
describe('PACKAGE and RETAINER are not single bookings', () => {
  it('refuses a package', () => {
    expect(
      resolveBookingPrice(
        { pricingModel: 'PACKAGE', priceCents: 60000, minPriceCents: null, maxPriceCents: null },
        null
      )
    ).toEqual({ status: 'REJECTED', reason: 'WRONG_BOOKING_ROUTE' })
  })

  it('refuses a retainer', () => {
    expect(
      resolveBookingPrice(
        { pricingModel: 'RETAINER', priceCents: 24000, minPriceCents: null, maxPriceCents: null },
        null
      )
    ).toEqual({ status: 'REJECTED', reason: 'WRONG_BOOKING_ROUTE' })
  })

  it('refuses a package even when an amount is supplied', () => {
    expect(
      resolveBookingPrice(
        { pricingModel: 'PACKAGE', priceCents: 60000, minPriceCents: null, maxPriceCents: null },
        10000
      ).status
    ).toBe('REJECTED')
  })
})

/**
 * Resolves what a booking actually costs, given the service's pricing model
 * and whatever the client chose.
 *
 * Pure, and deliberately strict: a client-supplied amount is validated rather
 * than trusted, because it arrives from the browser and decides what gets
 * charged.
 */

export type PricingModelName =
  | 'FIXED'
  | 'SLIDING_SCALE'
  | 'INTRO'
  | 'PACKAGE'
  | 'RETAINER'

export type PriceRejectionReason =
  | 'BELOW_MINIMUM'
  | 'ABOVE_MAXIMUM'
  | 'AMOUNT_NOT_ALLOWED'
  | 'RANGE_INVALID'
  /// Packages and retainers are sold through their own routes. Booking one as
  /// a single session would charge the whole package total for one meeting.
  | 'WRONG_BOOKING_ROUTE'

export interface PricedService {
  pricingModel: PricingModelName
  priceCents: number
  minPriceCents: number | null
  maxPriceCents: number | null
}

export type PriceVerdict =
  | { status: 'OK'; grossCents: number }
  | { status: 'REJECTED'; reason: PriceRejectionReason }

export function resolveBookingPrice(
  service: PricedService,
  chosenCents: number | null
): PriceVerdict {
  // A package's priceCents is the total for all its sessions, and a
  // retainer's is a monthly rate. Charging either as a single booking would
  // take far more than the client agreed to, so this route refuses them
  // outright rather than guessing.
  if (service.pricingModel === 'PACKAGE' || service.pricingModel === 'RETAINER') {
    return { status: 'REJECTED', reason: 'WRONG_BOOKING_ROUTE' }
  }

  if (service.pricingModel === 'FIXED' || service.pricingModel === 'INTRO') {
    // A chosen amount is ignored rather than rejected: the client UI does not
    // offer one for these models, so its presence is noise, not an attack.
    return { status: 'OK', grossCents: service.priceCents }
  }

  const { minPriceCents, maxPriceCents } = service
  if (
    minPriceCents === null ||
    maxPriceCents === null ||
    minPriceCents > maxPriceCents ||
    minPriceCents < 0
  ) {
    // A misconfigured range must not silently fall back to the list price --
    // that would charge someone an amount nobody agreed on.
    return { status: 'REJECTED', reason: 'RANGE_INVALID' }
  }

  if (chosenCents === null || !Number.isInteger(chosenCents) || chosenCents < 0) {
    return { status: 'REJECTED', reason: 'AMOUNT_NOT_ALLOWED' }
  }

  if (chosenCents < minPriceCents) return { status: 'REJECTED', reason: 'BELOW_MINIMUM' }
  if (chosenCents > maxPriceCents) return { status: 'REJECTED', reason: 'ABOVE_MAXIMUM' }

  return { status: 'OK', grossCents: chosenCents }
}

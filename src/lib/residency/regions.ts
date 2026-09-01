/**
 * Where a person is, and which deployment holds their data.
 *
 * These are two different facts and are kept apart on purpose. The country is
 * what data protection law attaches to; the region is where the bytes live.
 * Storing a Kenyan user's records in Johannesburg is still a cross-border
 * transfer under Kenya's DPA -- "Africa" is not a jurisdiction.
 *
 * NOTE: none of this is compliance. No data moves. What it buys is knowing
 * which rows would have to move, and a guard against code that assumes one
 * database.
 */

/** Deployment targets. A region is added when a deployment is, not before. */
export type DataRegionName = 'US_EAST' | 'AFRICA_SOUTH'

/**
 * Countries whose law conditions transferring their residents' personal data
 * abroad.
 *
 * Kenya's Data Protection Act 2019 and Nigeria's NDPA 2023. Neither forbids
 * transfer outright -- both require a lawful basis for it -- so this list
 * marks where that question has to be answered, not where service is refused.
 */
export const COUNTRIES_REQUIRING_LOCAL_RESIDENCY: readonly string[] = ['KE', 'NG'] as const

/**
 * Countries served from the African deployment.
 *
 * Explicit rather than a continent lookup: which markets are actually served
 * is a business decision, and a table makes it reviewable.
 */
const AFRICA_SOUTH_COUNTRIES: readonly string[] = [
  'KE', // Kenya
  'NG', // Nigeria
  'ZA', // South Africa
  'GH', // Ghana
  'UG', // Uganda
  'TZ', // Tanzania
  'RW', // Rwanda
  'ZM', // Zambia
  'ZW', // Zimbabwe
  'BW', // Botswana
  'MW', // Malawi
] as const

function normalise(country: string | null): string {
  return (country ?? '').trim().toUpperCase()
}

/**
 * Which deployment should hold this person's data.
 *
 * An unmapped country resolves to US_EAST. That is a recorded default -- it is
 * the only deployment that exists -- rather than a silent fallback, and a test
 * pins it.
 */
export function regionForCountry(country: string | null): DataRegionName {
  return AFRICA_SOUTH_COUNTRIES.includes(normalise(country)) ? 'AFRICA_SOUTH' : 'US_EAST'
}

export function requiresLocalResidency(country: string | null): boolean {
  return COUNTRIES_REQUIRING_LOCAL_RESIDENCY.includes(normalise(country))
}

/**
 * Guards code that touches two data subjects.
 *
 * A counselor's caseload can legitimately span regions, so crossing them has
 * to be a deliberate act rather than something that happens by default.
 */
export function assertSameRegion(a: DataRegionName, b: DataRegionName): void {
  if (a !== b) {
    throw new Error(`Cross-region operation refused: ${a} and ${b} are separate deployments.`)
  }
}

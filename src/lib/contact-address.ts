/**
 * A member's contact address: a real, physical place a person can be reached,
 * never a PO box.
 *
 * The requirement is deliberate. This app serves people in unsafe marriages,
 * and a mailed notice or a welfare check needs somewhere a person actually is,
 * not a box number that reveals nothing and reaches no one. So every field is
 * required and PO boxes are refused.
 *
 * The value is PHYSICAL-LOCATION PII -- the single most dangerous field to leak
 * for someone fleeing an abuser -- so it is sealed in users_phi alongside the
 * name and never stored in a plaintext column. This module owns only the shape
 * and the validation; src/lib/identity.ts owns the sealing.
 */

export interface ContactAddress {
  houseNumber: string
  street: string
  city: string
  /** Postal / ZIP code. */
  zip: string
  /** State / province / region. */
  state: string
  /** Country -- ISO-3166 alpha-2, matching User.residencyCountry. */
  country: string
}

export const CONTACT_ADDRESS_FIELDS: (keyof ContactAddress)[] = [
  'houseNumber',
  'street',
  'city',
  'zip',
  'state',
  'country',
]

/**
 * PO box detection. Matches the common forms -- "PO Box 12", "P.O. Box 12",
 * "POB 12", "post office box 12" -- case-insensitively and regardless of the
 * punctuation and spacing people use. Applied to the street and house-number
 * lines, which is where a box number is written.
 */
const PO_BOX = /\b(p\.?\s*o\.?\s*box|post\s+office\s+box|p\.?\s*o\.?\s*b\b)\b/i

export class ContactAddressError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ContactAddressError'
  }
}

/**
 * Validates and normalises a contact address, or throws ContactAddressError
 * with a message naming what is wrong.
 *
 * Trims every field, requires all six, and refuses a PO box in the street or
 * house-number lines. Branch on `.name === 'ContactAddressError'` at a route to
 * turn it into a 400.
 */
export function parseContactAddress(input: unknown): ContactAddress {
  if (!input || typeof input !== 'object') {
    throw new ContactAddressError('A contact address is required.')
  }
  const raw = input as Record<string, unknown>

  const cleaned = {} as ContactAddress
  for (const field of CONTACT_ADDRESS_FIELDS) {
    const value = raw[field]
    if (typeof value !== 'string' || value.trim().length === 0) {
      throw new ContactAddressError(`Your contact address needs a ${labelFor(field)}.`)
    }
    cleaned[field] = value.trim()
  }

  if (PO_BOX.test(cleaned.street) || PO_BOX.test(cleaned.houseNumber)) {
    throw new ContactAddressError(
      'A PO box cannot be used. Please enter the street address where you can be reached.'
    )
  }

  // ISO-3166 alpha-2, the same shape residencyCountry uses.
  if (!/^[A-Za-z]{2}$/.test(cleaned.country)) {
    throw new ContactAddressError('Country must be a two-letter country code.')
  }
  cleaned.country = cleaned.country.toUpperCase()

  return cleaned
}

/**
 * Validates and normalises a phone number, or throws ContactAddressError.
 *
 * Deliberately permissive on format (people write +1 (555) 123-4567, 07700
 * 900000, and so on) but strict on substance: 7 to 15 digits, the E.164 range,
 * and no letters. Reuses ContactAddressError so a route can branch on the one
 * name to turn any contact-detail problem into a 400.
 */
export function parsePhone(input: unknown): string {
  if (typeof input !== 'string' || input.trim().length === 0) {
    throw new ContactAddressError('A phone number is required.')
  }
  const value = input.trim()
  if (!/^\+?[\d\s().-]+$/.test(value)) {
    throw new ContactAddressError('Phone number contains invalid characters.')
  }
  const digits = (value.match(/\d/g) ?? []).length
  if (digits < 7 || digits > 15) {
    throw new ContactAddressError('Enter a valid phone number, including country code.')
  }
  return value
}

/** True when at least one address field carries a non-empty value. */
export function hasAnyAddressField(input: unknown): boolean {
  if (!input || typeof input !== 'object') return false
  const raw = input as Record<string, unknown>
  return CONTACT_ADDRESS_FIELDS.some(
    (f) => typeof raw[f] === 'string' && (raw[f] as string).trim().length > 0
  )
}

/** True when the value is a complete, PO-box-free contact address. */
export function isValidContactAddress(input: unknown): input is ContactAddress {
  try {
    parseContactAddress(input)
    return true
  } catch {
    return false
  }
}

function labelFor(field: keyof ContactAddress): string {
  switch (field) {
    case 'houseNumber':
      return 'house number'
    case 'zip':
      return 'ZIP or postal code'
    default:
      return field
  }
}

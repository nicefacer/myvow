/**
 * What a completed training course may be called.
 *
 * "CEU" and "continuing education" are credentialing claims, not marketing
 * words. Saying either without NBCC, APA or state-board approval is a false
 * claim, and a clinician who relied on it to satisfy a licence requirement
 * would have a real complaint against the platform.
 *
 * So the label is computed from the accreditation columns rather than written
 * anywhere. Certificate wording, catalogue copy and the counselor's badge all
 * derive from this function, which makes the claim impossible to express
 * without the accreditation actually existing -- stronger than a style guide a
 * marketing edit can quietly break.
 */

export type CredentialLabelName = 'TRAINING' | 'CONTINUING_EDUCATION'

export interface AccreditationSource {
  accreditingBody: string | null
  accreditationProviderNumber: string | null
}

function present(value: string | null): boolean {
  return typeof value === 'string' && value.trim().length > 0
}

/**
 * Both fields, or it is training.
 *
 * A body without a provider number is an aspiration, not an accreditation.
 */
export function credentialLabel(course: AccreditationSource): CredentialLabelName {
  return present(course.accreditingBody) && present(course.accreditationProviderNumber)
    ? 'CONTINUING_EDUCATION'
    : 'TRAINING'
}

/** The phrase shown to humans. The only place this wording lives. */
export function credentialWording(label: CredentialLabelName): string {
  return label === 'CONTINUING_EDUCATION'
    ? 'Continuing education credit'
    : 'Professional training — not accredited continuing education'
}

/**
 * When a completion stops being current.
 *
 * Null when the course sets no period: some training genuinely is one-off, and
 * inventing an expiry for it would nag counselors about nothing.
 */
export function expiresAtFrom(completedAt: Date, validityMonths: number | null): Date | null {
  if (validityMonths === null) return null
  if (!Number.isInteger(validityMonths) || validityMonths < 1) {
    throw new Error(`validityMonths must be a positive integer, got ${validityMonths}`)
  }

  const expires = new Date(completedAt.getTime())
  // Set to the first before shifting the month, so 31 January plus one month
  // lands in February rather than overflowing into March.
  const targetMonth = expires.getUTCMonth() + validityMonths
  const day = expires.getUTCDate()
  expires.setUTCDate(1)
  expires.setUTCMonth(targetMonth)
  const lastDayOfTarget = new Date(
    Date.UTC(expires.getUTCFullYear(), expires.getUTCMonth() + 1, 0)
  ).getUTCDate()
  expires.setUTCDate(Math.min(day, lastDayOfTarget))
  return expires
}

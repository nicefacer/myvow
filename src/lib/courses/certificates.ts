import crypto from 'crypto'

/**
 * Certificate identity and the public view of one.
 *
 * The token is the credential: a minister verifies a certificate by presenting
 * it, so it must be unguessable and non-enumerable. Thirty-two random bytes,
 * never a sequential id.
 */

/** Exactly what verification returns. Nothing may be added without thought. */
export const CERTIFICATE_PUBLIC_FIELDS = [
  'recipientNames',
  'courseTitle',
  'completedOn',
  'issuedAt',
  'contentHash',
] as const

export function mintCertificateToken(): string {
  return crypto.randomBytes(32).toString('hex')
}

export function hashCertificate(input: {
  recipientNames: string
  courseTitle: string
  completedOn: string
}): string {
  return crypto
    .createHash('sha256')
    .update(`${input.recipientNames}\n${input.courseTitle}\n${input.completedOn}`, 'utf8')
    .digest('hex')
}

/**
 * What a public verification request may see.
 *
 * Only what is printed on the document. Verification confirms a certificate is
 * genuine; it must not become a way to look up whether a given person went
 * through marriage preparation, so nothing identifying the enrollment, the
 * subject or the reviewer is included.
 */
export function publicCertificateView(cert: {
  recipientNames: string
  courseTitle: string
  completedOn: Date
  issuedAt: Date
  contentHash: string
}): Record<string, unknown> {
  return {
    recipientNames: cert.recipientNames,
    courseTitle: cert.courseTitle,
    completedOn: cert.completedOn.toISOString().slice(0, 10),
    issuedAt: cert.issuedAt.toISOString(),
    contentHash: cert.contentHash,
  }
}

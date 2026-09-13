import crypto from 'crypto'
import {
  type DisclosureDocument,
  type DisclosureKind,
  type EngagementConsent,
  type ProviderType,
} from '@prisma/client'
import { prisma } from '@/lib/prisma'

/** SHA-256 of a disclosure body, as stored in `contentHash`. */
export function hashDisclosureBody(body: string): string {
  return crypto.createHash('sha256').update(body, 'utf8').digest('hex')
}

/**
 * The disclosure a user must acknowledge for this provider type right now.
 *
 * Throws when none is active. There is no safe fallback: connecting someone to
 * a counselor without telling them what protections apply is the exact failure
 * this subsystem exists to prevent, so refusing to connect is correct.
 *
 * kind defaults to 'ENGAGEMENT', the per-session disclosure every counseling
 * engagement has always required. The other kinds are one-time HIPAA
 * paperwork (the Notice of Privacy Practices, the Business Associate
 * Agreement) that a member acknowledges once, not per engagement. Callers
 * that fetch a document without pinning the kind would silently accept
 * whichever kind happens to have the highest version for that provider type,
 * which is exactly the ambiguity a discriminator column exists to remove.
 */
export async function activeDisclosureFor(
  providerType: ProviderType,
  kind: DisclosureKind = 'ENGAGEMENT'
): Promise<DisclosureDocument> {
  const doc = await prisma.disclosureDocument.findFirst({
    where: {
      providerType,
      kind,
      retiredAt: null,
      effectiveFrom: { lte: new Date() },
    },
    orderBy: { version: 'desc' },
  })

  if (!doc) {
    throw new Error(
      `No active ${kind} document for ${providerType}. Refusing to open an engagement. Run: npm run disclosures:seed`
    )
  }
  return doc
}

export interface RecordConsentInput {
  subjectId: string
  counselorId: string
  ipAddress?: string | null
  userAgent?: string | null
}

/**
 * Writes one acknowledgement.
 *
 * Verifies the document's hash before writing. If a body were edited directly
 * in the database without a version bump, this throws rather than binding a
 * user to text that can no longer be reconstructed.
 */
export async function recordConsent(input: RecordConsentInput): Promise<EngagementConsent> {
  const counselor = await prisma.counselor.findUnique({
    where: { id: input.counselorId },
    select: { id: true, providerType: true, isApproved: true },
  })
  if (!counselor) throw new Error(`Unknown counselor ${input.counselorId}`)
  if (!counselor.isApproved) throw new Error(`Counselor ${input.counselorId} is not approved`)

  const doc = await activeDisclosureFor(counselor.providerType)

  const actual = hashDisclosureBody(doc.bodyMarkdown)
  if (actual !== doc.contentHash) {
    throw new Error(
      `Disclosure ${doc.id} has been altered since it was sealed (expected ${doc.contentHash}, got ${actual}). Refusing to record consent.`
    )
  }

  // Belt and braces: activeDisclosureFor already queried by provider type, but
  // binding a clinical disclosure to a pastoral counselor would misstate the
  // law to the user, so it is checked rather than assumed.
  if (doc.providerType !== counselor.providerType) {
    throw new Error('Disclosure provider type does not match the counselor')
  }

  return prisma.engagementConsent.create({
    data: {
      subjectId: input.subjectId,
      counselorId: counselor.id,
      disclosureDocumentId: doc.id,
      disclosureContentHash: doc.contentHash,
      providerTypeAtConsent: counselor.providerType,
      disclosureKind: doc.kind,
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent ?? null,
    },
  })
}

/**
 * A clinical engagement was opened before the member had the notice.
 *
 * Its own type because the caller must tell this apart from a genuine failure:
 * the member is not doing anything wrong, they simply have a page to read
 * first, and rendering this as an error would be both wrong and alarming.
 */
export class NppRequiredError extends Error {
  constructor() {
    super('The clinical privacy notice has not been acknowledged for this member.')
    this.name = 'NppRequiredError'
  }
}

/**
 * The only way a counseling session is created.
 *
 * Consent and session are written in one transaction. An orphaned consent is
 * harmless; a session without one is the liability, so if session creation
 * fails the acknowledgement rolls back with it.
 *
 * A clinical engagement additionally requires the Notice of Privacy Practices:
 * the covered-entity relationship starts here, and 45 CFR 164.520(c)(2)(i)
 * wants the notice in the member's hands no later than the first service
 * delivery. Pastoral coaching is deliberately exempt -- it is not a covered
 * entity, and demanding a HIPAA notice for it would misstate the law to the
 * member while blocking a lane HIPAA never reaches.
 */
export async function openSessionWithConsent(
  input: RecordConsentInput
): Promise<{ consent: EngagementConsent; sessionId: string }> {
  const counselorForGate = await prisma.counselor.findUnique({
    where: { id: input.counselorId },
    select: { providerType: true },
  })
  // Checked before the transaction rather than inside it: this is a refusal,
  // not a rollback, and a member who has not read the notice should never have
  // reached a write at all.
  if (counselorForGate?.providerType === 'CLINICAL_THERAPIST') {
    if (!(await hasActiveNppAcknowledgement(input.subjectId))) throw new NppRequiredError()
  }

  return prisma.$transaction(async (tx) => {
    const counselor = await tx.counselor.findUnique({
      where: { id: input.counselorId },
      select: { id: true, providerType: true, isApproved: true },
    })
    if (!counselor) throw new Error(`Unknown counselor ${input.counselorId}`)
    if (!counselor.isApproved) throw new Error(`Counselor ${input.counselorId} is not approved`)

    const doc = await activeDisclosureFor(counselor.providerType)
    const actual = hashDisclosureBody(doc.bodyMarkdown)
    if (actual !== doc.contentHash) {
      throw new Error(
        `Disclosure ${doc.id} has been altered since it was sealed. Refusing to open an engagement.`
      )
    }

    const consent = await tx.engagementConsent.create({
      data: {
        subjectId: input.subjectId,
        counselorId: counselor.id,
        disclosureDocumentId: doc.id,
        disclosureContentHash: doc.contentHash,
        providerTypeAtConsent: counselor.providerType,
        disclosureKind: doc.kind,
        ipAddress: input.ipAddress ?? null,
        userAgent: input.userAgent ?? null,
      },
    })

    const session = await tx.counselingSession.create({
      data: {
        subjectId: input.subjectId,
        counselorId: counselor.id,
        // Taken from the consent, not re-derived, so the disclosure and the
        // session can never describe different legal regimes.
        providerTypeAtMatch: consent.providerTypeAtConsent,
        consentId: consent.id,
      },
      select: { id: true },
    })

    return { consent, sessionId: session.id }
  })
}

export interface PlatformConsentInput {
  subjectId: string
  ipAddress?: string | null
  userAgent?: string | null
}

/**
 * Records acknowledgement of the AI companion disclosure.
 *
 * The counselor-shaped fields are null because there is no human provider. The
 * hash check is the same one recordConsent() performs, and for the same
 * reason: a body edited in the database must fail loudly rather than bind
 * someone to text nobody can reconstruct.
 */
export async function recordPlatformConsent(
  input: PlatformConsentInput
): Promise<EngagementConsent> {
  const doc = await activeDisclosureFor('AI_COMPANION')

  const actual = hashDisclosureBody(doc.bodyMarkdown)
  if (actual !== doc.contentHash) {
    throw new Error(
      `Disclosure ${doc.id} has been altered since it was sealed (expected ${doc.contentHash}, got ${actual}). Refusing to record consent.`
    )
  }

  return prisma.engagementConsent.create({
    data: {
      subjectId: input.subjectId,
      counselorId: null,
      disclosureDocumentId: doc.id,
      disclosureContentHash: doc.contentHash,
      providerTypeAtConsent: 'AI_COMPANION',
      disclosureKind: doc.kind,
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent ?? null,
    },
  })
}

/**
 * Whether this subject has acknowledged the disclosure that is active now.
 *
 * Keyed on the current document id, not merely on provider type: seeding a v2
 * mints a new id, so everyone is asked again when the text changes.
 *
 * Returns false rather than throwing when nothing is seeded. The caller is a
 * gate, and a gate that throws fails the request with a 500 instead of showing
 * the user the document they need to read.
 */
export async function hasActivePlatformConsent(subjectId: string): Promise<boolean> {
  const doc = await prisma.disclosureDocument.findFirst({
    where: {
      providerType: 'AI_COMPANION',
      kind: 'ENGAGEMENT',
      retiredAt: null,
      effectiveFrom: { lte: new Date() },
    },
    orderBy: { version: 'desc' },
  })
  if (!doc) return false

  const consent = await prisma.engagementConsent.findFirst({
    where: {
      subjectId,
      disclosureDocumentId: doc.id,
      providerTypeAtConsent: 'AI_COMPANION',
      disclosureKind: 'ENGAGEMENT',
    },
    select: { id: true },
  })
  return consent !== null
}

/**
 * Records that a member was given the clinical Notice of Privacy Practices.
 *
 * 45 CFR 164.520(c)(2)(ii) asks a covered entity to make a good faith effort
 * to obtain a written acknowledgement of receipt and to retain it. This is
 * that record: the notice's own hash, the timestamp, and the ip and agent that
 * together establish a particular person in a particular place saw particular
 * text.
 *
 * Keyed on subjectId, never userId, for the same reason every other row in
 * this table is -- recording that someone read a notice must not re-link
 * identity to clinical engagement.
 */
export async function recordNppAcknowledgement(
  input: PlatformConsentInput
): Promise<EngagementConsent> {
  const doc = await activeDisclosureFor('CLINICAL_THERAPIST', 'NOTICE_OF_PRIVACY_PRACTICES')

  const actual = hashDisclosureBody(doc.bodyMarkdown)
  if (actual !== doc.contentHash) {
    throw new Error(
      `Notice ${doc.id} has been altered since it was sealed (expected ${doc.contentHash}, got ${actual}). Refusing to record acknowledgement.`
    )
  }

  return prisma.engagementConsent.create({
    data: {
      subjectId: input.subjectId,
      counselorId: null,
      disclosureDocumentId: doc.id,
      disclosureContentHash: doc.contentHash,
      providerTypeAtConsent: 'CLINICAL_THERAPIST',
      disclosureKind: doc.kind,
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent ?? null,
    },
  })
}

/**
 * Whether this subject has acknowledged the notice that is active now.
 *
 * Keyed on the current document id, so publishing a v2 asks everyone again --
 * which is what "we will notify you of changes" has to mean in practice.
 */
export async function hasActiveNppAcknowledgement(subjectId: string): Promise<boolean> {
  const doc = await prisma.disclosureDocument.findFirst({
    where: {
      providerType: 'CLINICAL_THERAPIST',
      kind: 'NOTICE_OF_PRIVACY_PRACTICES',
      retiredAt: null,
      effectiveFrom: { lte: new Date() },
    },
    orderBy: { version: 'desc' },
  })
  if (!doc) return false

  const consent = await prisma.engagementConsent.findFirst({
    where: {
      subjectId,
      disclosureDocumentId: doc.id,
      disclosureKind: 'NOTICE_OF_PRIVACY_PRACTICES',
    },
    select: { id: true },
  })
  return consent !== null
}

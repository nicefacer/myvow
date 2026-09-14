import { type EngagementConsent, type ProviderType } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { hasLiveBaa } from '@/lib/baa'
import { activeDisclosureFor, hashDisclosureBody } from '@/lib/disclosure-registry'

/**
 * Both now live in disclosure-registry.ts, so that this module and baa.ts can
 * share them without importing each other. Re-exported here because every
 * existing caller imports them from '@/lib/consent' and there is no reason to
 * make them move.
 */
export { activeDisclosureFor, hashDisclosureBody }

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
 * A clinical counselor with no live BAA was about to receive PHI.
 *
 * Distinct from NppRequiredError because the party at fault is different: the
 * member has done nothing and must not be shown a document to sign. This one
 * is ours and the counselor's to fix.
 *
 * Carries the id so a route can act on it -- alert an operator, link an admin
 * to that counselor's paperwork -- without re-parsing the message. The id is
 * for us, not for the member: naming a therapist in a refusal shown to
 * somebody who was trying to book them tells them who is out of compliance,
 * which is neither theirs to know nor anything they can act on.
 */
export class BaaRequiredError extends Error {
  readonly counselorId: string

  constructor(counselorId: string) {
    super(`Counselor ${counselorId} has no business associate agreement on file.`)
    this.name = 'BaaRequiredError'
    this.counselorId = counselorId
  }
}

/**
 * The two clinical gates, in the order the member can act on them.
 *
 * Every path that puts a member into a durable relationship with a clinical
 * therapist goes through here, not just the one that writes a
 * CounselingSession row. Booking a session, buying a package, accepting a
 * quote and starting a retainer each take payment, hand the payment gateway
 * the member's email and give the therapist a paying clinical client -- which
 * is first service delivery by any honest reading of 45 CFR 164.520(c)(2)(i),
 * the point by which the notice is owed. Those four routes reached a therapist
 * with neither gate until this existed.
 *
 * One function rather than five copies, because five copies is how one of them
 * quietly stops checking.
 *
 * Pastoral coaching is deliberately ungated. It is not a covered-entity
 * relationship, so demanding a HIPAA notice for it would misstate the law to
 * the member while blocking a lane HIPAA never reaches.
 *
 * `providerType` is for a caller that already holds the counselor row -- it
 * skips a SELECT this function would otherwise repeat. Only ever pass one read
 * from the row `counselorId` names: a provider type from some other counselor
 * would gate the wrong lane.
 */
export async function requireClinicalGates(input: {
  counselorId: string
  subjectId: string
  providerType?: ProviderType
}): Promise<void> {
  let providerType = input.providerType
  if (providerType === undefined) {
    const counselor = await prisma.counselor.findUnique({
      where: { id: input.counselorId },
      select: { providerType: true },
    })
    // Deliberately not an optional chain. A counselor id that resolves to
    // nothing must not fall through as "not clinical" -- that is a gate that
    // opens when the lookup fails, and the id came from a request body.
    if (!counselor) throw new Error(`Unknown counselor ${input.counselorId}`)
    providerType = counselor.providerType
  }
  if (providerType !== 'CLINICAL_THERAPIST') return

  // The member's own outstanding step is checked first. If both are missing,
  // the notice is the one they can actually do something about, and sending
  // them a refusal about their therapist's paperwork instead would be a dead
  // end.
  if (!(await hasActiveNppAcknowledgement(input.subjectId))) throw new NppRequiredError()
  // Exactly one counterparty, never a spread of the whole input: hasLiveBaa
  // refuses to answer about none or both, because Prisma drops an undefined
  // key from a where clause and the question would otherwise become "is anyone
  // at all signed", which is true as soon as one therapist is.
  if (!(await hasLiveBaa({ counselorId: input.counselorId }))) {
    throw new BaaRequiredError(input.counselorId)
  }
}

/**
 * The only way a CounselingSession row is created.
 *
 * Consent and session are written in one transaction. An orphaned consent is
 * harmless; a session without one is the liability, so if session creation
 * fails the acknowledgement rolls back with it.
 *
 * A clinical engagement must clear both gates first, and they are one policy
 * rather than two: before a member and a licensed therapist are joined, the
 * member must hold the Notice of Privacy Practices and the therapist must hold
 * a live business associate agreement. The covered-entity relationship starts
 * at that join, 45 CFR 164.520(c)(2)(i) wants the notice in the member's hands
 * no later than the first service delivery, and a therapist with no agreement
 * on file may not lawfully receive the member's information at all.
 *
 * Pastoral coaching is deliberately exempt from both. It is not a
 * covered-entity relationship, so there is no notice owed and no PHI to put
 * under an agreement, and gating it would misstate the law to the member while
 * blocking a lane HIPAA never reaches.
 *
 * This is not the only path those gates guard -- the payment routes create the
 * same clinical relationship without ever writing a CounselingSession row, and
 * they call requireClinicalGates too.
 */
export async function openSessionWithConsent(
  input: RecordConsentInput
): Promise<{ consent: EngagementConsent; sessionId: string }> {
  return prisma.$transaction(async (tx) => {
    const counselor = await tx.counselor.findUnique({
      where: { id: input.counselorId },
      select: { id: true, providerType: true, isApproved: true },
    })
    if (!counselor) throw new Error(`Unknown counselor ${input.counselorId}`)
    if (!counselor.isApproved) throw new Error(`Counselor ${input.counselorId} is not approved`)

    // Inside the transaction, on the row already fetched above, rather than on
    // a second SELECT before it. Nothing has been written at this point, so
    // throwing here still aborts with an empty transaction -- and reusing this
    // row means a counselor id that resolves to nothing has already been
    // refused two lines up, instead of reaching a gate that reads providerType
    // off a null and skips itself.
    await requireClinicalGates({
      counselorId: counselor.id,
      subjectId: input.subjectId,
      providerType: counselor.providerType,
    })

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

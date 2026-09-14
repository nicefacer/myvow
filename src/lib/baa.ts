/**
 * Signing the HIPAA Business Associate Agreement, and asking whether it is
 * signed.
 *
 * MyVow is the covered entity for clinical services; the counselor or church
 * signing here is the business associate. See src/lib/baa-text.ts for why that
 * direction matters.
 */
import { type BusinessAssociateAgreement } from '@prisma/client'
import { prisma } from '@/lib/prisma'
// From the shared leaf module rather than from consent.ts: consent.ts imports
// hasLiveBaa from here for its clinical gate, and importing back would make a
// cycle whose exports are undefined on whichever side evaluates second.
import { activeDisclosureFor, hashDisclosureBody } from '@/lib/disclosure-registry'

export interface SignBaaInput {
  counselorId?: string
  churchId?: string
  signerName: string
  signerTitle: string
  signerEmail: string
  ipAddress?: string | null
  userAgent?: string | null
}

export interface BaaParty {
  counselorId?: string
  churchId?: string
}

/**
 * The three refusals below are typed for the same reason consent.ts types
 * NppRequiredError: a caller has to tell them apart, and the only other way to
 * do that is a regex on the message, which breaks silently the day someone
 * rewords a sentence. They are separated by what the caller must do about
 * them -- fix the call, complete credentialing, or stop the deploy -- because
 * that is the distinction a route turns into a status code.
 *
 * Branch on `name`, not `instanceof`: a route and this module can end up with
 * separate copies of the class through a bundler boundary, and `name` survives
 * that.
 */

/**
 * The call itself is malformed: no counterparty, two of them, or a signature
 * attributed to nobody.
 *
 * No signer can reach this state through a form that works, so it is a bug in
 * the caller rather than anything the person at the keyboard can act on.
 */
export class BaaInputError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BaaInputError'
  }
}

/**
 * The sealed agreement no longer hashes to the value it was sealed with.
 *
 * Nothing a user did, and nothing a user can fix: someone edited a body
 * straight in the database, and every signature recorded against it from now
 * on would point at text the repository cannot reproduce. It is an operational
 * alarm, not a validation failure.
 */
export class BaaDocumentAlteredError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BaaDocumentAlteredError'
  }
}

/**
 * The counselor has no ClinicalExtension to record the signature against.
 *
 * The NppRequiredError case exactly: the counselor is not doing anything
 * wrong, they have a step to finish first -- credentialing, with a licence, an
 * NPI and malpractice cover -- and rendering this as a failure would be both
 * wrong and alarming. Carries the id so a route can link to that counselor's
 * credentialing without re-parsing the message.
 */
export class ClinicalCredentialsRequiredError extends Error {
  readonly counselorId: string

  constructor(counselorId: string, matchedRows: number) {
    super(
      `Counselor ${counselorId} has no clinical extension to record a signature against (matched ${matchedRows} rows). Refusing to record a business associate agreement for a counselor with no clinical credentials.`
    )
    this.name = 'ClinicalCredentialsRequiredError'
    this.counselorId = counselorId
  }
}

/**
 * Exactly one counterparty, checked before any query runs.
 *
 * A CHECK constraint already refuses a row naming two counterparties or none,
 * so signBaa would fail anyway -- but hasLiveBaa has no such backstop. An
 * undefined id is dropped from a Prisma where clause rather than matching
 * nothing, so asking the gate about nobody would match the first live
 * agreement in the table and answer true for a party that never signed. Both
 * functions go through here so the two can never drift apart.
 */
function soleCounterparty(party: BaaParty): { counselorId: string } | { churchId: string } {
  if (Number(Boolean(party.counselorId)) + Number(Boolean(party.churchId)) !== 1) {
    throw new BaaInputError('A business associate agreement names exactly one counterparty.')
  }
  return party.counselorId ? { counselorId: party.counselorId } : { churchId: party.churchId! }
}

/**
 * Records a click-through signature.
 *
 * The signature and the ClinicalExtension timestamp are written in one
 * transaction. A flag saying a BAA is signed with no agreement behind it is
 * the exact gap this task closes, so it must not become possible to end up
 * with one because the second write failed.
 */
export async function signBaa(input: SignBaaInput): Promise<BusinessAssociateAgreement> {
  const counterparty = soleCounterparty(input)

  // Blank-but-present is the realistic failure -- a form field submitted empty
  // -- and VarChar is happy to store a space. An agreement attributed to
  // nobody binds nobody.
  for (const [field, value] of [
    ['signer name', input.signerName],
    ['signer title', input.signerTitle],
    ['signer email', input.signerEmail],
  ] as const) {
    if (!value?.trim()) throw new BaaInputError(`A ${field} is required to sign.`)
  }

  const doc = await activeDisclosureFor('CLINICAL_THERAPIST', 'BUSINESS_ASSOCIATE_AGREEMENT')

  // Nothing in the schema ties agreementContentHash to the document it points
  // at, so this recomputation is the only thing standing between a body edited
  // straight in the database and a signature recorded against text nobody can
  // reproduce. Same check openSessionWithConsent performs, for the same reason.
  const actual = hashDisclosureBody(doc.bodyMarkdown)
  if (actual !== doc.contentHash) {
    throw new BaaDocumentAlteredError(
      `Agreement ${doc.id} has been altered since it was sealed (expected ${doc.contentHash}, got ${actual}). Refusing to record a signature.`
    )
  }

  return prisma.$transaction(async (tx) => {
    const signed = await tx.businessAssociateAgreement.create({
      data: {
        // The validated counterparty is what gets written, not the raw input,
        // so the row and the ClinicalExtension branch below can never describe
        // different parties. Spreading over two explicit nulls also normalises
        // a blank id: an empty-string counselorId is falsy to soleCounterparty,
        // so it validates as a church signature, and writing input.counselorId
        // here would have put '' in a uuid column that num_nonnulls() then
        // counts as a second counterparty.
        counselorId: null,
        churchId: null,
        ...counterparty,
        disclosureDocumentId: doc.id,
        agreementContentHash: doc.contentHash,
        signerName: input.signerName.trim(),
        signerTitle: input.signerTitle.trim(),
        signerEmail: input.signerEmail.trim(),
        ipAddress: input.ipAddress ?? null,
        userAgent: input.userAgent ?? null,
      },
    })

    if ('counselorId' in counterparty) {
      // The mirror carries the newest signature, never an older live one. The
      // live-agreement indexes are per (counterparty, document), so a
      // counselor who signs v2 without revoking v1 holds two live rows and
      // this one column has to choose. It takes the row just written: a date
      // predating the agreement now in force would read as coverage that does
      // not exist, and since signedAt defaults to now() the column also stays
      // monotonic.
      //
      // hasLiveBaa, not this column, is what gates a match. The column is a
      // denormalised convenience for admin and audit views, and revocation
      // does not clear it.
      const mirrored = await tx.clinicalExtension.updateMany({
        where: { counselorId: counterparty.counselorId },
        data: { baaSignedAt: signed.signedAt },
      })

      // updateMany reports success on zero rows. Left unchecked, a counselor
      // with no ClinicalExtension would leave here with a signature recorded
      // and the flag silently unset -- the two records disagreeing, which is
      // the one thing this transaction exists to prevent, in the direction
      // nobody checks. It is also the right refusal on its own terms: signing
      // as an individual business associate means being a clinical provider,
      // and a counselor row with no clinical extension carries no licence, NPI
      // or malpractice cover to be one. Throwing inside the transaction rolls
      // the signature back with it.
      if (mirrored.count !== 1) {
        throw new ClinicalCredentialsRequiredError(counterparty.counselorId, mirrored.count)
      }
    }

    return signed
  })
}

/**
 * Whether this party has a live signature against the agreement in force now.
 *
 * Keyed on the current document id, not merely on the counterparty: seeding a
 * v2 mints a new id, so everyone is asked to sign again when the terms change.
 * That is also what makes the per-(counterparty, document) unique indexes
 * sufficient -- an unrevoked v1 row is live, but it is not an answer to this
 * question.
 *
 * Returns false rather than throwing when nothing is seeded, because the caller
 * is a gate and a gate that throws fails the request with a 500 instead of
 * showing the signer the agreement they need to sign. Being asked about no
 * party at all is different: that is a caller bug, not a state anyone can be
 * in, and it throws.
 */
export async function hasLiveBaa(party: BaaParty): Promise<boolean> {
  const counterparty = soleCounterparty(party)

  const doc = await prisma.disclosureDocument.findFirst({
    where: {
      providerType: 'CLINICAL_THERAPIST',
      kind: 'BUSINESS_ASSOCIATE_AGREEMENT',
      retiredAt: null,
      effectiveFrom: { lte: new Date() },
    },
    orderBy: { version: 'desc' },
  })
  if (!doc) return false

  const found = await prisma.businessAssociateAgreement.findFirst({
    where: {
      disclosureDocumentId: doc.id,
      revokedAt: null,
      ...counterparty,
    },
    select: { id: true },
  })
  return found !== null
}

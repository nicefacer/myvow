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
import { activeDisclosureFor, hashDisclosureBody } from '@/lib/consent'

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
    throw new Error('A business associate agreement names exactly one counterparty.')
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
    if (!value?.trim()) throw new Error(`A ${field} is required to sign.`)
  }

  const doc = await activeDisclosureFor('CLINICAL_THERAPIST', 'BUSINESS_ASSOCIATE_AGREEMENT')

  // Nothing in the schema ties agreementContentHash to the document it points
  // at, so this recomputation is the only thing standing between a body edited
  // straight in the database and a signature recorded against text nobody can
  // reproduce. Same check recordConsent performs, for the same reason.
  const actual = hashDisclosureBody(doc.bodyMarkdown)
  if (actual !== doc.contentHash) {
    throw new Error(
      `Agreement ${doc.id} has been altered since it was sealed (expected ${doc.contentHash}, got ${actual}). Refusing to record a signature.`
    )
  }

  return prisma.$transaction(async (tx) => {
    const signed = await tx.businessAssociateAgreement.create({
      data: {
        counselorId: input.counselorId ?? null,
        churchId: input.churchId ?? null,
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
        throw new Error(
          `Counselor ${counterparty.counselorId} has no clinical extension to record a signature against (matched ${mirrored.count} rows). Refusing to record a business associate agreement for a counselor with no clinical credentials.`
        )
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

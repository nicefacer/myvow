import { hashDisclosureBody } from '@/lib/consent'
import { MYVOW_BAA_V1 } from '@/lib/baa-text'

jest.mock('@/lib/prisma', () => ({
  prisma: {
    disclosureDocument: { findFirst: jest.fn() },
    businessAssociateAgreement: { create: jest.fn(), findFirst: jest.fn(), findMany: jest.fn() },
    clinicalExtension: { updateMany: jest.fn() },
    $transaction: jest.fn(),
  },
}))

import { prisma } from '@/lib/prisma'
import {
  signBaa,
  hasLiveBaa,
  BaaInputError,
  BaaDocumentAlteredError,
  ClinicalCredentialsRequiredError,
} from '@/lib/baa'

const body = MYVOW_BAA_V1.body

const doc = {
  id: 'baa-doc-1',
  providerType: 'CLINICAL_THERAPIST',
  kind: 'BUSINESS_ASSOCIATE_AGREEMENT',
  version: 1,
  title: MYVOW_BAA_V1.title,
  bodyMarkdown: body,
  contentHash: hashDisclosureBody(body),
}

/** The timestamp the database would stamp on the row signBaa is writing now. */
const SIGNED_AT = new Date('2026-09-13T12:00:00Z')

/**
 * The timestamp on a signature this counselor already holds. Deliberately a
 * year earlier than SIGNED_AT, so "newest" and "earliest" are far enough apart
 * that no clock question can blur them.
 */
const EARLIER_SIGNED_AT = new Date('2025-09-13T12:00:00Z')

const signer = {
  signerName: 'Dana Reyes',
  signerTitle: 'Privacy Officer',
  signerEmail: 'dana.reyes@test.invalid',
}

/**
 * The transaction client is the real mock object, so assertions read the same
 * jest.fn whether signBaa reached it through `tx` or through `prisma`. A
 * restructuring that moved a write out of the transaction would therefore not
 * quietly change what these tests observe -- `$transaction` is asserted
 * separately for that.
 */
beforeEach(() => {
  jest.clearAllMocks()
  ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue(doc)
  ;(prisma.businessAssociateAgreement.create as jest.Mock).mockImplementation(
    async ({ data }: { data: Record<string, unknown> }) => ({
      id: 'baa-1',
      signedAt: SIGNED_AT,
      revokedAt: null,
      ...data,
    })
  )
  ;(prisma.clinicalExtension.updateMany as jest.Mock).mockResolvedValue({ count: 1 })
  // An empty ledger by default. Tests that need an existing signature to be
  // visible put one here; leaving it unset would make a lookup return undefined
  // and hide the difference between "found nothing" and "never asked".
  ;(prisma.businessAssociateAgreement.findMany as jest.Mock).mockResolvedValue([])
  ;(prisma.$transaction as jest.Mock).mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) =>
    fn({
      businessAssociateAgreement: prisma.businessAssociateAgreement,
      clinicalExtension: prisma.clinicalExtension,
    })
  )
})

describe('signBaa', () => {
  it('records the signer, the document and the hash', async () => {
    await signBaa({ counselorId: 'coun-1', ...signer })

    const arg = (prisma.businessAssociateAgreement.create as jest.Mock).mock.calls[0][0]
    expect(arg.data.counselorId).toBe('coun-1')
    expect(arg.data.churchId).toBeNull()
    expect(arg.data.disclosureDocumentId).toBe(doc.id)
    expect(arg.data.agreementContentHash).toBe(doc.contentHash)
    expect(arg.data.signerName).toBe('Dana Reyes')
    expect(arg.data.signerTitle).toBe('Privacy Officer')
    expect(arg.data.signerEmail).toBe('dana.reyes@test.invalid')
  })

  it('fetches the business associate agreement, not whatever clinical document has the highest version', async () => {
    await signBaa({ counselorId: 'coun-1', ...signer })

    const arg = (prisma.disclosureDocument.findFirst as jest.Mock).mock.calls[0][0]
    expect(arg.where.kind).toBe('BUSINESS_ASSOCIATE_AGREEMENT')
    expect(arg.where.providerType).toBe('CLINICAL_THERAPIST')
  })

  it('retains the ip and user agent as evidence', async () => {
    await signBaa({ counselorId: 'coun-1', ...signer, ipAddress: '1.2.3.4', userAgent: 'jest' })

    const arg = (prisma.businessAssociateAgreement.create as jest.Mock).mock.calls[0][0]
    expect(arg.data.ipAddress).toBe('1.2.3.4')
    expect(arg.data.userAgent).toBe('jest')
  })

  // A signature with no name binds nobody. Blank-but-present is the realistic
  // failure -- a form field submitted empty -- so it is rejected here rather
  // than trusted to the column type, which is happy to store a space.
  it('refuses a blank signer name or title', async () => {
    await expect(
      signBaa({ counselorId: 'c1', signerName: '  ', signerTitle: 'Owner', signerEmail: 'a@b.c' })
    ).rejects.toThrow(/signer/i)
    await expect(
      signBaa({ counselorId: 'c1', signerName: 'Dana', signerTitle: '\t', signerEmail: 'a@b.c' })
    ).rejects.toThrow(/signer/i)
    await expect(
      signBaa({ counselorId: 'c1', signerName: 'Dana', signerTitle: 'Owner', signerEmail: ' ' })
    ).rejects.toThrow(/signer/i)
    expect(prisma.businessAssociateAgreement.create).not.toHaveBeenCalled()
  })

  it('stores the signer fields trimmed, so a padded field cannot pass as a different name', async () => {
    await signBaa({
      counselorId: 'coun-1',
      signerName: '  Dana Reyes  ',
      signerTitle: ' Privacy Officer ',
      signerEmail: ' dana.reyes@test.invalid ',
    })

    const arg = (prisma.businessAssociateAgreement.create as jest.Mock).mock.calls[0][0]
    expect(arg.data.signerName).toBe('Dana Reyes')
    expect(arg.data.signerTitle).toBe('Privacy Officer')
    expect(arg.data.signerEmail).toBe('dana.reyes@test.invalid')
  })

  it('refuses when neither or both counterparties are named', async () => {
    await expect(
      signBaa({ signerName: 'A', signerTitle: 'B', signerEmail: 'a@b.c' })
    ).rejects.toThrow(/exactly one/i)
    await expect(
      signBaa({ counselorId: 'c1', churchId: 'ch1', signerName: 'A', signerTitle: 'B', signerEmail: 'a@b.c' })
    ).rejects.toThrow(/exactly one/i)
    expect(prisma.businessAssociateAgreement.create).not.toHaveBeenCalled()
  })

  /**
   * An empty-string id is falsy, so the validator reads it exactly as a missing
   * one: alone it names no counterparty, and alongside a church it is not a
   * second one. What must not happen is the '' reaching the row. It is not
   * null, so num_nonnulls() would count two counterparties and the uuid cast
   * would fail -- loudly, but for a reason nobody reading the insert would
   * expect. Writing the validated counterparty instead of the raw input is what
   * closes that gap.
   */
  it('treats an empty-string counterparty id the same as a missing one', async () => {
    await expect(signBaa({ counselorId: '', ...signer })).rejects.toThrow(/exactly one/i)
    expect(prisma.businessAssociateAgreement.create).not.toHaveBeenCalled()

    await signBaa({ counselorId: '', churchId: 'church-1', ...signer })

    const arg = (prisma.businessAssociateAgreement.create as jest.Mock).mock.calls[0][0]
    expect(arg.data.counselorId).toBeNull()
    expect(arg.data.churchId).toBe('church-1')
    // A blank counselor id is not a counselor: nothing is mirrored for one.
    expect(prisma.clinicalExtension.updateMany).not.toHaveBeenCalled()
  })

  /**
   * The database does not tie agreementContentHash to the document it points
   * at -- nothing in the schema compares the two. So the only thing standing
   * between a body edited straight in the database and a signature recorded
   * against text nobody can reproduce is this recomputation, exactly as
   * openSessionWithConsent performs it before an acknowledgement.
   */
  it('refuses when the sealed agreement no longer matches its hash', async () => {
    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue({
      ...doc,
      bodyMarkdown: body + ' tampered',
    })

    await expect(signBaa({ counselorId: 'coun-1', ...signer })).rejects.toThrow(/altered/i)
    expect(prisma.businessAssociateAgreement.create).not.toHaveBeenCalled()
    expect(prisma.$transaction).not.toHaveBeenCalled()
  })

  it('refuses when no agreement is seeded', async () => {
    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue(null)

    await expect(signBaa({ counselorId: 'coun-1', ...signer })).rejects.toThrow(/No active/i)
    expect(prisma.businessAssociateAgreement.create).not.toHaveBeenCalled()
  })

  it('mirrors the signature onto ClinicalExtension.baaSignedAt in the same transaction', async () => {
    await signBaa({ counselorId: 'coun-1', ...signer })

    expect(prisma.$transaction).toHaveBeenCalled()
    const arg = (prisma.clinicalExtension.updateMany as jest.Mock).mock.calls[0][0]
    expect(arg.where.counselorId).toBe('coun-1')
    expect(arg.data.baaSignedAt).toEqual(SIGNED_AT)
  })

  /**
   * The mirror carries the newest signature, never an older live one.
   *
   * A counselor can hold two live rows at once: the partial unique indexes are
   * per (counterparty, document), so signing v2 without revoking v1 collides
   * with nothing. baaSignedAt is one column and has to pick. It takes the row
   * just written, because a date predating the agreement now in force would
   * read as coverage that does not exist -- and because signedAt defaults to
   * now(), taking the new row also makes the column monotonic.
   */
  it('advances baaSignedAt to the signature just written, not to an older live one', async () => {
    // The fixture that makes the two readings distinguishable. Without an
    // older live row in the world, "newest" and "earliest" pick the same
    // signature and the assertion below reduces to created === created.
    const olderLiveSignature = {
      id: 'baa-v1',
      counselorId: 'coun-1',
      churchId: null,
      disclosureDocumentId: 'baa-doc-0',
      signedAt: EARLIER_SIGNED_AT,
      revokedAt: null,
    }
    // Both lookup shapes, because either is how an implementation that reached
    // for an existing signature would find one -- and either would then mirror
    // EARLIER_SIGNED_AT and fail here.
    ;(prisma.businessAssociateAgreement.findFirst as jest.Mock).mockResolvedValue(
      olderLiveSignature
    )
    ;(prisma.businessAssociateAgreement.findMany as jest.Mock).mockResolvedValue([
      olderLiveSignature,
    ])

    await signBaa({ counselorId: 'coun-1', ...signer })

    const created = await (prisma.businessAssociateAgreement.create as jest.Mock).mock.results[0]
      .value
    const mirrored = (prisma.clinicalExtension.updateMany as jest.Mock).mock.calls[0][0]
    expect(mirrored.data.baaSignedAt).toEqual(created.signedAt)
    expect(mirrored.data.baaSignedAt).not.toEqual(EARLIER_SIGNED_AT)
    // Guards the fixture rather than the code: if the two dates ever stopped
    // being ordered, the assertion above would pass while proving nothing.
    expect(created.signedAt.getTime()).toBeGreaterThan(EARLIER_SIGNED_AT.getTime())
  })

  it('does not touch ClinicalExtension when a church signs', async () => {
    await signBaa({ churchId: 'church-1', ...signer })

    const arg = (prisma.businessAssociateAgreement.create as jest.Mock).mock.calls[0][0]
    expect(arg.data.churchId).toBe('church-1')
    expect(arg.data.counselorId).toBeNull()
    expect(prisma.clinicalExtension.updateMany).not.toHaveBeenCalled()
  })

  /**
   * updateMany reports success on zero rows, so a counselor with no
   * ClinicalExtension would leave here with a signature recorded and the flag
   * silently unset -- the two records disagreeing is the one thing the
   * transaction exists to prevent, and it would be doing it in the direction
   * nobody checks. Signing as an individual business associate also means
   * being a clinical provider, and a counselor row with no clinical extension
   * carries no licence, NPI or malpractice cover to be one.
   *
   * The throw happens inside the transaction callback, so Postgres rolls the
   * signature back with it.
   *
   * These mocks have no rollback semantics, so what is provable here is
   * placement: the ledger row is written first and the refusal comes after it,
   * which is what makes the refusal a rollback rather than a precondition. That
   * the row actually disappears is proved against a real database, and a real
   * append-only trigger, in baa-ledger.integration.test.ts.
   */
  it('writes the signature and then refuses when the counselor has no clinical extension', async () => {
    ;(prisma.clinicalExtension.updateMany as jest.Mock).mockResolvedValue({ count: 0 })

    const error = await signBaa({ counselorId: 'coun-1', ...signer }).then(
      () => null,
      (thrown: unknown) => thrown
    )

    expect(error).toBeInstanceOf(ClinicalCredentialsRequiredError)
    expect((error as ClinicalCredentialsRequiredError).name).toBe(
      'ClinicalCredentialsRequiredError'
    )
    expect((error as ClinicalCredentialsRequiredError).counselorId).toBe('coun-1')

    expect(prisma.$transaction).toHaveBeenCalled()
    expect(prisma.businessAssociateAgreement.create).toHaveBeenCalledTimes(1)

    // Ordering, not merely both-were-called: a refusal that ran before the
    // create would leave nothing to roll back, and the test would go on passing
    // while describing a guarantee that no longer existed.
    const created = (prisma.businessAssociateAgreement.create as jest.Mock).mock
      .invocationCallOrder[0]
    const refusedAfter = (prisma.clinicalExtension.updateMany as jest.Mock).mock
      .invocationCallOrder[0]
    expect(created).toBeLessThan(refusedAfter)
  })
})

/**
 * A caller has to tell these three apart, and the only alternative to a type is
 * a regex on the message -- which goes on matching nothing the day someone
 * rewords a sentence, with no test failing to say so. The signing route branches
 * on `name`: a malformed call is a bug to fix, a counselor without a clinical
 * extension has credentialing to finish, and an altered agreement stops
 * everything.
 *
 * Asserted on `name` rather than only on instanceof, because that is what a
 * caller on the far side of a bundler boundary can actually rely on.
 */
describe('typed refusals', () => {
  it('names a malformed call BaaInputError', async () => {
    for (const badInput of [
      { ...signer },
      { counselorId: 'c1', churchId: 'ch1', ...signer },
      { counselorId: 'c1', ...signer, signerName: '  ' },
    ]) {
      const error = await signBaa(badInput).then(
        () => null,
        (thrown: unknown) => thrown
      )
      expect(error).toBeInstanceOf(BaaInputError)
      expect((error as BaaInputError).name).toBe('BaaInputError')
    }
  })

  it('names an altered agreement BaaDocumentAlteredError', async () => {
    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue({
      ...doc,
      bodyMarkdown: body + ' tampered',
    })

    const error = await signBaa({ counselorId: 'coun-1', ...signer }).then(
      () => null,
      (thrown: unknown) => thrown
    )
    expect(error).toBeInstanceOf(BaaDocumentAlteredError)
    expect((error as BaaDocumentAlteredError).name).toBe('BaaDocumentAlteredError')
    // Not the input type: a tampered seal is an operational alarm, and a caller
    // that folded it into a 400 would answer a break-glass event with a form
    // validation message.
    expect(error).not.toBeInstanceOf(BaaInputError)
  })
})

describe('hasLiveBaa', () => {
  beforeEach(() => {
    ;(prisma.businessAssociateAgreement.findFirst as jest.Mock).mockResolvedValue({ id: 'baa-1' })
  })

  it('is true when a live signature exists, false when it does not', async () => {
    expect(await hasLiveBaa({ counselorId: 'coun-1' })).toBe(true)
    ;(prisma.businessAssociateAgreement.findFirst as jest.Mock).mockResolvedValue(null)
    expect(await hasLiveBaa({ counselorId: 'coun-1' })).toBe(false)
  })

  it('ignores a revoked agreement', async () => {
    await hasLiveBaa({ counselorId: 'coun-1' })
    const arg = (prisma.businessAssociateAgreement.findFirst as jest.Mock).mock.calls[0][0]
    expect(arg.where.revokedAt).toBeNull()
  })

  it('asks only about the version in force now', async () => {
    await hasLiveBaa({ counselorId: 'coun-1' })

    const docArg = (prisma.disclosureDocument.findFirst as jest.Mock).mock.calls[0][0]
    expect(docArg.where.kind).toBe('BUSINESS_ASSOCIATE_AGREEMENT')
    expect(docArg.orderBy).toEqual({ version: 'desc' })

    const arg = (prisma.businessAssociateAgreement.findFirst as jest.Mock).mock.calls[0][0]
    expect(arg.where.disclosureDocumentId).toBe(doc.id)
  })

  it('keys a church on churchId and never on the counselor slot', async () => {
    await hasLiveBaa({ churchId: 'church-1' })
    const arg = (prisma.businessAssociateAgreement.findFirst as jest.Mock).mock.calls[0][0]
    expect(arg.where.churchId).toBe('church-1')
    expect(arg.where.counselorId).toBeUndefined()
  })

  // A gate that throws fails the request with a 500 instead of showing the
  // signer the agreement they need to sign, so an unseeded database is false
  // rather than an exception.
  it('is false, not throwing, when no agreement is seeded', async () => {
    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue(null)
    expect(await hasLiveBaa({ counselorId: 'coun-1' })).toBe(false)
    expect(prisma.businessAssociateAgreement.findFirst).not.toHaveBeenCalled()
  })

  /**
   * Being asked about nobody is a caller bug, not a state a signer can be in,
   * and the two safe-looking answers are both wrong: an undefined id is
   * dropped from a Prisma where clause, so the query would match any live
   * agreement at all and answer true for a party that never signed.
   */
  it('refuses to answer when neither or both counterparties are named', async () => {
    await expect(hasLiveBaa({})).rejects.toThrow(/exactly one/i)
    await expect(hasLiveBaa({ counselorId: 'c1', churchId: 'ch1' })).rejects.toThrow(/exactly one/i)
  })
})

/**
 * @jest-environment node
 */

/**
 * A business associate agreement is the document a regulator asks for when the
 * relationship behind clinical_extensions."baaSignedAt" is questioned, so the
 * rules that keep it trustworthy belong in the database rather than in the
 * caller. Application code can be bypassed by a script, a console or a future
 * caller; a CHECK constraint, a partial unique index and a trigger cannot.
 *
 * The rules proved below are the ways this ledger could quietly stop being
 * evidence: an agreement bound to two counterparties at once, two live
 * signatures for the same counterparty and document, a signature whose signer
 * was edited after the fact, an agreement that ended before it began, and --
 * the one permitted change -- a revocation that the append-only trigger has to
 * let through or the relationship could never be ended at all.
 *
 * One test here is about signBaa rather than the schema, and belongs in this
 * file for the same reason: it asserts that a signature written inside signBaa's
 * transaction is gone after the ClinicalExtension mirror refuses. A row in an
 * append-only table disappearing is something only a real transaction can do,
 * so a mock cannot prove it.
 *
 * Every rejection is matched against the constraint or trigger message that
 * should have produced it, so a test cannot go on passing because a fixture
 * broke and the statement failed for some other reason entirely.
 *
 * Seeds its own disclosure document, counselor and church in beforeAll rather
 * than relying on `npm run disclosures:seed`: analytics-queries.integration
 * .test.ts truncates every table in myvow_test in its own beforeAll to stay
 * hermetic regardless of jest's file order, so a suite depending on an external
 * seed step would pass or fail depending on which ran first.
 *
 * Nothing is torn down. The agreement rows written here cannot be deleted --
 * that is the guarantee under test -- and they hold Restrict foreign keys on
 * the counselor, church and document fixtures, so removing those would fail
 * too. Each run uses fresh fixtures keyed on Date.now(), so reruns accumulate
 * rows instead of colliding with the live-agreement unique indexes. The one
 * exception is SIGNING_DOCUMENT, which is upserted at a fixed version on
 * purpose -- see the comment on it.
 * `npm run test:db:reset` is what actually clears any of this.
 *
 * DATABASE_URL is repointed at myvow_test before the module under test is
 * imported, because PrismaClient constructs at import time and reads it once.
 */

const TEST_DB = 'myvow_test'

function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set; cannot derive the test database URL.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}

process.env.DATABASE_URL = testDatabaseUrl()

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
// Required, not imported, and only after the repoint above: @/lib/baa pulls in
// the @/lib/prisma singleton, which constructs PrismaClient at import time and
// reads DATABASE_URL once. A top-of-file `import` would be hoisted above the
// assignment and point the module under test at the development database.
const { signBaa, ClinicalCredentialsRequiredError } = require('@/lib/baa')
const { hashDisclosureBody } = require('@/lib/consent')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

const RUN = Date.now()

// A version far outside the real seed's 1-2 range, so this fixture can never
// collide with (and never be mistaken for) an actual seeded disclosure. Unique
// per run so a rerun gets its own document and its own live-agreement slot.
//
// `version` is an int4, so the full RUN does not fit the way it does in the
// email and slug below; RUN modulo a billion does, and still keeps the whole
// value clear of the seed range. That leaves a billion buckets rather than the
// thousand an earlier `% 1000` gave: nothing here is ever cleaned up, and at a
// thousand buckets the birthday bound makes beforeAll die on the
// (providerType, kind, version) unique index after a few dozen accumulated
// runs. Two runs now have to land the same millisecond-of-11.6-days to collide.
const AGREEMENT_DOCUMENT = {
  providerType: 'CLINICAL_THERAPIST' as const,
  kind: 'BUSINESS_ASSOCIATE_AGREEMENT' as const,
  version: 900000000 + (RUN % 1_000_000_000),
  title: 'Fixture: business associate agreement',
  bodyMarkdown: 'fixture body, not a real agreement',
  contentHash: '0'.repeat(64),
  effectiveFrom: new Date('2020-01-01T00:00:00Z'),
}

/**
 * The document signBaa is made to sign, as opposed to the one the raw-insert
 * tests above point their rows at.
 *
 * Two things separate it from AGREEMENT_DOCUMENT. Its contentHash is the real
 * SHA-256 of its body, computed with the same function signBaa recomputes with,
 * because signBaa refuses to sign a document whose seal has moved -- a fixture
 * with a placeholder hash would be rejected as tampered-with before it ever
 * reached the transaction under test. And its version is fixed rather than
 * keyed on the run, because activeDisclosureFor serves the highest version:
 * with a per-run version, a document left behind by a run up to 11.6 days ago
 * could outrank this one (the RUN modulo wraps), and signBaa would sign that
 * instead. Fixed means upserted, which is why it is the only fixture here that
 * survives a rerun by design.
 *
 * 2000000000 sits above the whole 900000000-1899999999 fixture range above and
 * below the int4 ceiling, so nothing this file generates can ever outrank it.
 */
const SIGNING_DOCUMENT = {
  providerType: 'CLINICAL_THERAPIST' as const,
  kind: 'BUSINESS_ASSOCIATE_AGREEMENT' as const,
  version: 2000000000,
  title: 'Fixture: signable business associate agreement',
  bodyMarkdown: 'fixture body for signBaa, not a real agreement',
  contentHash: hashDisclosureBody('fixture body for signBaa, not a real agreement'),
  effectiveFrom: new Date('2020-01-01T00:00:00Z'),
}

let documentId: string
let counselorId: string
let churchId: string

function signature(overrides: Record<string, unknown> = {}) {
  return {
    disclosureDocumentId: documentId,
    agreementContentHash: AGREEMENT_DOCUMENT.contentHash,
    signerName: 'Dana Reyes',
    signerTitle: 'Privacy Officer',
    signerEmail: 'dana.reyes@test.invalid',
    ...overrides,
  }
}

// Each test that leaves a live agreement behind needs its own counterparty:
// the live-agreement unique index is one of the rules under test, so sharing
// the beforeAll church between them would make later tests fail on that index
// rather than on the behaviour they are actually asserting.
let churchSequence = 0
async function disposableChurch(): Promise<string> {
  churchSequence += 1
  const church = await prisma.church.create({
    data: {
      name: 'Fixture Congregation',
      slug: `baa-ledger-fixture-${RUN}-${churchSequence}`,
    },
    select: { id: true },
  })
  return church.id
}

// Same reasoning as disposableChurch, plus one of its own: the counselor below
// is the subject of a rollback test, and reusing the beforeAll counselor -- who
// already holds a live agreement from the append-only tests -- would make the
// insert collide with the live-agreement index instead of reaching the mirror
// check that is supposed to roll it back.
let counselorSequence = 0
async function disposableCounselor(): Promise<string> {
  counselorSequence += 1
  const counselor = await prisma.counselor.create({
    data: {
      providerType: 'CLINICAL_THERAPIST',
      firstName: 'Fixture',
      lastName: 'Counselor',
      emailAddress: `baa-ledger-fixture-${RUN}-${counselorSequence}@test.invalid`,
      hourlyRateCents: 10_000,
      isApproved: true,
      approvedAt: new Date(),
    },
    select: { id: true },
  })
  return counselor.id
}

beforeAll(async () => {
  const document = await prisma.disclosureDocument.create({
    data: AGREEMENT_DOCUMENT,
    select: { id: true },
  })
  documentId = document.id

  // Upserted rather than created: this one has a fixed version, so a rerun
  // finds the row a previous run left behind. See SIGNING_DOCUMENT.
  await prisma.disclosureDocument.upsert({
    where: {
      providerType_kind_version: {
        providerType: SIGNING_DOCUMENT.providerType,
        kind: SIGNING_DOCUMENT.kind,
        version: SIGNING_DOCUMENT.version,
      },
    },
    create: SIGNING_DOCUMENT,
    update: SIGNING_DOCUMENT,
  })

  const counselor = await prisma.counselor.create({
    data: {
      providerType: 'CLINICAL_THERAPIST',
      firstName: 'Fixture',
      lastName: 'Counselor',
      emailAddress: `baa-ledger-fixture-${RUN}@test.invalid`,
      hourlyRateCents: 10_000,
      isApproved: true,
      approvedAt: new Date(),
    },
    select: { id: true },
  })
  counselorId = counselor.id

  churchId = await disposableChurch()
})

afterAll(async () => {
  // Deliberately no cleanup -- see the file header.
  await prisma.$disconnect()
})

describe('business_associate_agreements counterparty constraint', () => {
  // Each assertion names the constraint it expects. Asserting only that
  // something threw would keep passing on the day a fixture breaks and the
  // insert fails for an unrelated reason, leaving the guard untested.
  it('refuses a row with two counterparties', async () => {
    await expect(
      prisma.businessAssociateAgreement.create({
        data: signature({ counselorId, churchId }),
      })
    ).rejects.toThrow(/one_counterparty/)
  })

  it('refuses a row with no counterparty at all', async () => {
    await expect(
      prisma.businessAssociateAgreement.create({
        data: signature({ counselorId: null, churchId: null }),
      })
    ).rejects.toThrow(/one_counterparty/)
  })
})

describe('business_associate_agreements revocation ordering', () => {
  it('refuses a revocation dated before the signature', async () => {
    await expect(
      prisma.businessAssociateAgreement.create({
        data: signature({
          churchId: await disposableChurch(),
          signedAt: new Date('2026-05-05T00:00:00Z'),
          revokedAt: new Date('2026-04-04T00:00:00Z'),
        }),
      })
    ).rejects.toThrow(/revoked_after_signed/)
  })

  it('admits a revocation dated after the signature', async () => {
    const agreement = await prisma.businessAssociateAgreement.create({
      data: signature({
        churchId: await disposableChurch(),
        signedAt: new Date('2026-05-05T00:00:00Z'),
      }),
    })

    const revoked = await prisma.businessAssociateAgreement.update({
      where: { id: agreement.id },
      data: { revokedAt: new Date('2026-06-06T00:00:00Z') },
    })
    expect(revoked.revokedAt).toEqual(new Date('2026-06-06T00:00:00Z'))
  })
})

describe('business_associate_agreements live-agreement uniqueness', () => {
  it('refuses a second live agreement for the same counterparty and document', async () => {
    const soleSigner = await disposableChurch()

    const first = await prisma.businessAssociateAgreement.create({
      data: signature({ churchId: soleSigner }),
    })
    // The precondition the second insert has to collide with: a live (unrevoked)
    // agreement for this church and document. Without it the rejection below
    // would prove nothing about the partial index.
    expect(first.churchId).toBe(soleSigner)
    expect(first.revokedAt).toBeNull()

    await expect(
      prisma.businessAssociateAgreement.create({
        data: signature({ churchId: soleSigner, signerName: 'Someone Else' }),
      })
    ).rejects.toThrow(/Unique constraint failed on the fields: \(`churchId`,`disclosureDocumentId`\)/)
  })
})

describe('business_associate_agreements append-only trigger', () => {
  it('refuses an edit to the signer name', async () => {
    const agreement = await prisma.businessAssociateAgreement.create({
      data: signature({ counselorId }),
    })

    await expect(
      prisma.businessAssociateAgreement.update({
        where: { id: agreement.id },
        data: { signerName: 'someone else' },
      })
    ).rejects.toThrow(/only admits revocation/)
  })

  it('refuses a delete', async () => {
    const agreement = await prisma.businessAssociateAgreement.create({
      data: signature({ churchId: await disposableChurch(), signerEmail: 'delete@test.invalid' }),
    })

    await expect(
      prisma.businessAssociateAgreement.delete({ where: { id: agreement.id } })
    ).rejects.toThrow(/append-only \(attempted DELETE\)/)
  })

  /**
   * REGRESSION: one exception to what may be CHANGED is not one exception
   * overall.
   *
   * The trigger above is FOR EACH ROW, and Postgres never offers a TRUNCATE to
   * a row-level trigger, so emptying the ledger was not a change to any row and
   * was not refused by anything. Every signature a regulator might ask for went
   * in one statement.
   *
   * The message is the plain append-only wording rather than "only admits
   * revocation", because this guard runs a function of its own: a
   * statement-level trigger has no NEW or OLD for the revocation comparison to
   * read, and a TRUNCATE is not a candidate revocation that failed to qualify.
   * See 20261027214040_remaining_append_only_logs_refuse_truncate.
   *
   * Inside a transaction that always rolls back: TRUNCATE is transactional in
   * Postgres, so if the guard ever goes missing this fails as a test rather
   * than emptying myvow_test for every suite that follows. The agreement rows
   * cannot be restored any other way -- that is the guarantee under test.
   */
  it('refuses a TRUNCATE of the ledger', async () => {
    await prisma.businessAssociateAgreement.create({
      data: signature({ churchId: await disposableChurch(), signerEmail: 'truncate@test.invalid' }),
    })
    const before = await prisma.businessAssociateAgreement.count()
    expect(before).toBeGreaterThan(0)

    await expect(
      prisma.$transaction(async (tx: { $executeRawUnsafe(sql: string): Promise<number> }) => {
        await tx.$executeRawUnsafe('TRUNCATE "business_associate_agreements"')
        throw new Error('TRUNCATE was not refused')
      })
    ).rejects.toThrow(/business_associate_agreements is append-only \(attempted TRUNCATE\)/)

    expect(await prisma.businessAssociateAgreement.count()).toBe(before)
  })

  /**
   * Both timestamps are pinned, and both come from this process.
   *
   * signedAt defaults to CURRENT_TIMESTAMP -- the Postgres container's clock --
   * while a `new Date()` here is the host's. The two disagree by a few
   * milliseconds routinely under Docker Desktop, and when the container runs
   * ahead the revoked_after_signed CHECK correctly refuses a revocation that
   * appears to predate its own signature. That made this test fail about two
   * runs in five. A tolerance would be the wrong fix twice over: the skew has
   * no bound to size a tolerance against, and a row revoked at now+60s
   * describes an agreement revoked in the future. The subject here is the
   * trigger admitting a revocation at all, not the signedAt default, so taking
   * the database clock out of the comparison costs the test nothing.
   */
  it('admits a revocation', async () => {
    const agreement = await prisma.businessAssociateAgreement.create({
      data: signature({
        churchId,
        signerEmail: 'revoke@test.invalid',
        signedAt: new Date('2026-05-05T00:00:00Z'),
      }),
    })

    const revoked = await prisma.businessAssociateAgreement.update({
      where: { id: agreement.id },
      data: { revokedAt: new Date('2026-06-06T00:00:00Z') },
    })
    expect(revoked.revokedAt).toEqual(new Date('2026-06-06T00:00:00Z'))
    expect(revoked.signerName).toBe('Dana Reyes')
  })

  // signedAt is pinned here too. The trigger is a BEFORE trigger and so speaks
  // ahead of the CHECK, which is why this one never flaked -- but that ordering
  // is not this test's subject, and a revocation dated unambiguously after its
  // signature means the rejection below can only be the trigger's.
  it('refuses an edit that rides along with a revocation', async () => {
    const agreement = await prisma.businessAssociateAgreement.create({
      data: signature({
        churchId: await disposableChurch(),
        signerEmail: 'ride-along@test.invalid',
        signedAt: new Date('2026-05-05T00:00:00Z'),
      }),
    })

    await expect(
      prisma.businessAssociateAgreement.update({
        where: { id: agreement.id },
        data: {
          revokedAt: new Date('2026-06-06T00:00:00Z'),
          signerTitle: 'Someone Else Entirely',
        },
      })
    ).rejects.toThrow(/only admits revocation/)
  })

  it('refuses un-revoking and re-revoking an already revoked agreement', async () => {
    const agreement = await prisma.businessAssociateAgreement.create({
      data: signature({
        churchId: await disposableChurch(),
        signerEmail: 'twice@test.invalid',
        // Pinned rather than left to the CURRENT_TIMESTAMP default, so that
        // every date below comes from one clock. The previous form compared
        // host time against the container's and bought its margin with
        // Date.now() + 60_000 -- a row asserting an agreement revoked in the
        // future, to dodge a skew that has no upper bound to size a margin
        // against.
        signedAt: new Date('2026-05-05T00:00:00Z'),
      }),
    })
    // Both revocation dates are unambiguously after signedAt, so the only guard
    // that can be speaking below is the trigger rather than the
    // revoked-after-signed CHECK.
    await prisma.businessAssociateAgreement.update({
      where: { id: agreement.id },
      data: { revokedAt: new Date('2026-06-06T00:00:00Z') },
    })

    await expect(
      prisma.businessAssociateAgreement.update({
        where: { id: agreement.id },
        data: { revokedAt: null },
      })
    ).rejects.toThrow(/only admits revocation/)

    await expect(
      prisma.businessAssociateAgreement.update({
        where: { id: agreement.id },
        data: { revokedAt: new Date('2026-07-07T00:00:00Z') },
      })
    ).rejects.toThrow(/only admits revocation/)
  })
})

/**
 * The rollback the unit tests cannot reach.
 *
 * signBaa writes the signature and the ClinicalExtension mirror in one
 * transaction, and refuses -- from inside it -- when the counselor has no
 * clinical extension to mirror onto. Mocked, that is only an ordering
 * assertion. What has to be true is stronger and stranger: a row in an
 * append-only table, which no DELETE can remove and which the trigger above
 * refuses every mutation to, has to be gone afterwards. Only the real database
 * can say so, because it is the transaction, not the application, that undoes
 * it.
 *
 * A signature recorded for a counselor carrying no licence, NPI or malpractice
 * cover is the failure this prevents, and it would be un-deletable evidence of
 * a relationship that was never credentialed.
 */
describe('signBaa transaction rollback', () => {
  it('leaves no agreement behind when the counselor has no clinical extension', async () => {
    // No clinical extension is created for this counselor -- that absence is
    // the condition under test.
    const uncredentialed = await disposableCounselor()

    await expect(
      signBaa({
        counselorId: uncredentialed,
        signerName: 'Dana Reyes',
        signerTitle: 'Privacy Officer',
        signerEmail: 'rollback@test.invalid',
      })
    ).rejects.toBeInstanceOf(ClinicalCredentialsRequiredError)

    // The whole point: the ledger row that was written inside the transaction
    // is not there. Counted across every document rather than the signing one,
    // so a row written against some other agreement could not hide.
    const surviving = await prisma.businessAssociateAgreement.count({
      where: { counselorId: uncredentialed },
    })
    expect(surviving).toBe(0)
  })

  /**
   * The precondition the test above depends on, asserted rather than assumed.
   *
   * If signBaa refused before opening the transaction -- an unseeded document,
   * a seal that did not verify -- there would have been no row to roll back,
   * and "no agreement survives" would pass while proving nothing. A counselor
   * who does have a clinical extension takes the same path to the same
   * transaction and comes out the other side with a row, which is what shows
   * the write above was genuinely reached and genuinely undone.
   */
  it('writes the agreement and the mirror when the counselor is credentialed', async () => {
    const credentialed = await disposableCounselor()
    await prisma.clinicalExtension.create({
      data: {
        counselorId: credentialed,
        providerType: 'CLINICAL_THERAPIST',
        // Ten digits, because that is what an NPI is, and unique per run on the
        // same RUN-modulo convention the fixture version above uses.
        npiNumber: String(1_000_000_000 + (RUN % 1_000_000_000)),
        stateLicensureType: 'LMFT',
        licenseRegistrationNumber: `fixture-${RUN}`,
        malpracticePolicyNumber: `fixture-${RUN}`,
        insuranceCarrierName: 'Fixture Mutual',
        lastVerificationDate: new Date('2026-01-01T00:00:00Z'),
      },
    })

    const signed = await signBaa({
      counselorId: credentialed,
      signerName: 'Dana Reyes',
      signerTitle: 'Privacy Officer',
      signerEmail: 'credentialed@test.invalid',
    })

    expect(signed.counselorId).toBe(credentialed)
    expect(signed.churchId).toBeNull()
    expect(signed.agreementContentHash).toBe(SIGNING_DOCUMENT.contentHash)

    const extension = await prisma.clinicalExtension.findUnique({
      where: { counselorId: credentialed },
      select: { baaSignedAt: true },
    })
    expect(extension.baaSignedAt).toEqual(signed.signedAt)
  })
})

export {}

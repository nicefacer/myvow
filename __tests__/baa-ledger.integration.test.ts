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
 * rows instead of colliding with the live-agreement unique indexes.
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

beforeAll(async () => {
  const document = await prisma.disclosureDocument.create({
    data: AGREEMENT_DOCUMENT,
    select: { id: true },
  })
  documentId = document.id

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

  it('admits a revocation', async () => {
    const agreement = await prisma.businessAssociateAgreement.create({
      data: signature({ churchId, signerEmail: 'revoke@test.invalid' }),
    })

    const revoked = await prisma.businessAssociateAgreement.update({
      where: { id: agreement.id },
      data: { revokedAt: new Date() },
    })
    expect(revoked.revokedAt).toBeInstanceOf(Date)
    expect(revoked.signerName).toBe('Dana Reyes')
  })

  it('refuses an edit that rides along with a revocation', async () => {
    const agreement = await prisma.businessAssociateAgreement.create({
      data: signature({
        churchId: await disposableChurch(),
        signerEmail: 'ride-along@test.invalid',
      }),
    })

    await expect(
      prisma.businessAssociateAgreement.update({
        where: { id: agreement.id },
        data: { revokedAt: new Date(), signerTitle: 'Someone Else Entirely' },
      })
    ).rejects.toThrow(/only admits revocation/)
  })

  it('refuses un-revoking and re-revoking an already revoked agreement', async () => {
    const agreement = await prisma.businessAssociateAgreement.create({
      data: signature({ churchId: await disposableChurch(), signerEmail: 'twice@test.invalid' }),
    })
    // Both revocation dates are after signedAt, which defaults to now(), so the
    // only guard that can be speaking below is the trigger rather than the
    // revoked-after-signed CHECK.
    await prisma.businessAssociateAgreement.update({
      where: { id: agreement.id },
      data: { revokedAt: new Date(Date.now() + 60_000) },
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
        data: { revokedAt: new Date(Date.now() + 120_000) },
      })
    ).rejects.toThrow(/only admits revocation/)
  })
})

export {}

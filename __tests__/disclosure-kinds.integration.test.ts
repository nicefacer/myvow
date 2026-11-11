/**
 * @jest-environment node
 */

/**
 * The CHECK constraint is the real guarantee here -- application code can be
 * bypassed by a script, a console or a future caller, and this table is the
 * one that answers a subpoena.
 *
 * Seeds the disclosure_documents fixture rows it needs in beforeAll, rather
 * than depending on `npm run disclosures:seed` having been run against
 * myvow_test first: analytics-queries.integration.test.ts truncates every
 * table in myvow_test to stay hermetic regardless of jest's file order, so a
 * suite that depended on an external seed step would pass or fail depending
 * on which suite happened to run first.
 *
 * The counselor-less engagement fixture is removed again in afterAll because
 * its one consented row is always rejected, leaving nothing referencing it.
 * The notice fixture is NOT removed: the accepted-row test below succeeds on
 * purpose, and engagement_consents is append-only by trigger, so the row it
 * writes outlives the test run and holds a Restrict foreign key on the
 * document. Deleting the document afterward would just fail. Each accepted
 * row uses a fresh random subjectId, so reruns accumulate rows rather than
 * colliding with the one-per-subject-per-document unique index.
 * `npm run test:db:reset` is what actually clears any of this.
 *
 * DATABASE_URL is repointed at myvow_test before the module under test is
 * imported, because PrismaClient constructs at import time and reads it once.
 */
import crypto from 'crypto'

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

// A version far outside the real seed's 1-2 range, so this fixture can never
// collide with (and never be mistaken for) an actual seeded disclosure.
const FIXTURE = {
  providerType: 'CLINICAL_THERAPIST' as const,
  kind: 'ENGAGEMENT' as const,
  version: 900000001,
  title: 'Fixture: clinical engagement disclosure',
  bodyMarkdown: 'fixture body, not a real disclosure',
  contentHash: '0'.repeat(64),
  effectiveFrom: new Date('2020-01-01T00:00:00Z'),
}

// Same out-of-range version convention as FIXTURE above, for the notice kind
// the old constraint could never accept a counselor-less row for.
const NOTICE_FIXTURE = {
  providerType: 'CLINICAL_THERAPIST' as const,
  kind: 'NOTICE_OF_PRIVACY_PRACTICES' as const,
  version: 900000001,
  title: 'Fixture: notice of privacy practices',
  bodyMarkdown: 'fixture body, not a real disclosure',
  contentHash: '0'.repeat(64),
  effectiveFrom: new Date('2020-01-01T00:00:00Z'),
}

// A real counselor, needed only so the negative notice-with-counselor test
// below is rejected by the CHECK constraint under test, not by the unrelated
// foreign key on counselorId.
const COUNSELOR_EMAIL = `disclosure-kinds-fixture-${Date.now()}@test.invalid`
let counselorId: string

beforeAll(async () => {
  await prisma.disclosureDocument.upsert({
    where: {
      providerType_kind_version: {
        providerType: FIXTURE.providerType,
        kind: FIXTURE.kind,
        version: FIXTURE.version,
      },
    },
    create: FIXTURE,
    update: FIXTURE,
  })

  await prisma.disclosureDocument.upsert({
    where: {
      providerType_kind_version: {
        providerType: NOTICE_FIXTURE.providerType,
        kind: NOTICE_FIXTURE.kind,
        version: NOTICE_FIXTURE.version,
      },
    },
    create: NOTICE_FIXTURE,
    update: NOTICE_FIXTURE,
  })

  const counselor = await prisma.counselor.create({
    data: {
      providerType: 'CLINICAL_THERAPIST',
      firstName: 'Fixture',
      lastName: 'Counselor',
      emailAddress: COUNSELOR_EMAIL,
      hourlyRateCents: 10_000,
      isApproved: true,
      approvedAt: new Date(),
    },
    select: { id: true },
  })
  counselorId = counselor.id
})

afterAll(async () => {
  await prisma.disclosureDocument.deleteMany({
    where: {
      providerType: FIXTURE.providerType,
      kind: FIXTURE.kind,
      version: FIXTURE.version,
    },
  })
  // NOTICE_FIXTURE is deliberately left in place -- see the file header.
  await prisma.counselor.delete({ where: { id: counselorId } })
  await prisma.$disconnect()
})

/**
 * REGRESSION: the ledger could not be edited, but it could be emptied.
 *
 * Every comment in this file leans on engagement_consents being append-only by
 * trigger -- it is the reason nothing here is torn down. That guard is declared
 * FOR EACH ROW, and Postgres never offers a TRUNCATE to a row-level trigger, so
 * the table that answers a subpoena could be emptied by one statement.
 * 20261027214040_remaining_append_only_logs_refuse_truncate refuses it.
 *
 * CASCADE is required, not incidental: counseling_sessions references this
 * table, so without it the statement is refused by the foreign key before the
 * guard is reached and the test would prove nothing. With it, the refusal has
 * to come from the guard -- and it takes the whole statement down, so the
 * tables the cascade named keep their rows too.
 *
 * The attempt runs in a transaction that always rolls back. TRUNCATE is
 * transactional in Postgres, so if the guard ever goes missing this reports as
 * a failing test rather than as a myvow_test emptied of consents, sessions and
 * messages for every suite that follows.
 */
describe('engagement_consents append-only trigger', () => {
  it('refuses a TRUNCATE of the ledger', async () => {
    const doc = await prisma.disclosureDocument.findFirstOrThrow({
      where: {
        providerType: NOTICE_FIXTURE.providerType,
        kind: NOTICE_FIXTURE.kind,
        version: NOTICE_FIXTURE.version,
      },
    })
    await prisma.engagementConsent.create({
      data: {
        subjectId: crypto.randomUUID(),
        counselorId: null,
        disclosureDocumentId: doc.id,
        disclosureContentHash: doc.contentHash,
        providerTypeAtConsent: 'CLINICAL_THERAPIST',
        disclosureKind: 'NOTICE_OF_PRIVACY_PRACTICES',
      },
    })
    const before = await prisma.engagementConsent.count()
    expect(before).toBeGreaterThan(0)

    await expect(
      prisma.$transaction(async (tx: { $executeRawUnsafe(sql: string): Promise<number> }) => {
        await tx.$executeRawUnsafe('TRUNCATE "engagement_consents" CASCADE')
        throw new Error('TRUNCATE was not refused')
      })
    ).rejects.toThrow(/engagement_consents is append-only \(attempted TRUNCATE\)/)

    expect(await prisma.engagementConsent.count()).toBe(before)
  })
})

describe('engagement_consents counselor constraint', () => {
  it('refuses a clinical engagement with no counselor', async () => {
    const doc = await prisma.disclosureDocument.findFirst({
      where: {
        providerType: FIXTURE.providerType,
        kind: FIXTURE.kind,
        version: FIXTURE.version,
      },
    })
    expect(doc).not.toBeNull()

    // Not cleaned up afterward: engagement_consents is append-only by
    // trigger, and this insert is supposed to be rejected anyway, so there is
    // no row here to remove. `npm run test:db:reset` is what resets the
    // database between runs.
    await expect(
      prisma.engagementConsent.create({
        data: {
          subjectId: '00000000-0000-4000-8000-000000000001',
          counselorId: null,
          disclosureDocumentId: doc.id,
          disclosureContentHash: doc.contentHash,
          providerTypeAtConsent: 'CLINICAL_THERAPIST',
          disclosureKind: 'ENGAGEMENT',
        },
      })
    ).rejects.toThrow()
  })
})

// The capability this migration actually adds: a one-time HIPAA
// acknowledgement (a notice, or a business associate agreement) is not an
// engagement, so it must be writable with no counselor at all. The old
// constraint had no such branch -- every non-null-counselor row was rejected
// outright, engagement or not. A typo in the new branch (`=` where `<>`
// belongs) would make either of the tests below fail, which is exactly what
// the old suite could not detect.
describe('engagement_consents notice/BAA constraint', () => {
  it('accepts a notice-of-privacy-practices acknowledgement with no counselor', async () => {
    const doc = await prisma.disclosureDocument.findFirst({
      where: {
        providerType: NOTICE_FIXTURE.providerType,
        kind: NOTICE_FIXTURE.kind,
        version: NOTICE_FIXTURE.version,
      },
    })
    expect(doc).not.toBeNull()

    // Not cleaned up afterward: engagement_consents is append-only by
    // trigger. A fresh random subjectId keeps this insert from colliding
    // with the one-per-subject-per-document unique index on a rerun.
    const consent = await prisma.engagementConsent.create({
      data: {
        subjectId: crypto.randomUUID(),
        counselorId: null,
        disclosureDocumentId: doc.id,
        disclosureContentHash: doc.contentHash,
        providerTypeAtConsent: 'CLINICAL_THERAPIST',
        disclosureKind: 'NOTICE_OF_PRIVACY_PRACTICES',
      },
    })
    expect(consent.id).toEqual(expect.any(String))
    expect(consent.counselorId).toBeNull()
  })

  it('refuses a notice-of-privacy-practices acknowledgement with a counselor', async () => {
    const doc = await prisma.disclosureDocument.findFirst({
      where: {
        providerType: NOTICE_FIXTURE.providerType,
        kind: NOTICE_FIXTURE.kind,
        version: NOTICE_FIXTURE.version,
      },
    })
    expect(doc).not.toBeNull()

    // Not cleaned up afterward, for the same reason as above: the insert is
    // supposed to be rejected, so there is no row here to remove.
    await expect(
      prisma.engagementConsent.create({
        data: {
          subjectId: crypto.randomUUID(),
          counselorId,
          disclosureDocumentId: doc.id,
          disclosureContentHash: doc.contentHash,
          providerTypeAtConsent: 'CLINICAL_THERAPIST',
          disclosureKind: 'NOTICE_OF_PRIVACY_PRACTICES',
        },
      })
    ).rejects.toThrow()
  })
})

export {}

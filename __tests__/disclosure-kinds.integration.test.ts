/**
 * @jest-environment node
 */

/**
 * The CHECK constraint is the real guarantee here -- application code can be
 * bypassed by a script, a console or a future caller, and this table is the
 * one that answers a subpoena.
 *
 * Seeds the one disclosure_documents fixture row it needs in beforeAll and
 * removes it in afterAll, rather than depending on `npm run disclosures:seed`
 * having been run against myvow_test first: analytics-queries.integration.test.ts
 * truncates every table in myvow_test to stay hermetic regardless of jest's
 * file order, so a suite that depended on an external seed step would pass or
 * fail depending on which suite happened to run first. Nothing here needs
 * cleaning up in engagement_consents -- the insert below is rejected by the
 * CHECK constraint, and that table is append-only by trigger regardless.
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
})

afterAll(async () => {
  await prisma.disclosureDocument.deleteMany({
    where: {
      providerType: FIXTURE.providerType,
      kind: FIXTURE.kind,
      version: FIXTURE.version,
    },
  })
  await prisma.$disconnect()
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

export {}

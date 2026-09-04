/**
 * @jest-environment node
 */

/**
 * The named analytics queries, against a real database.
 *
 * The boundary tests prove the allowlist refuses PHI columns. These prove the
 * queries actually built on top of it emit nothing identifying -- which is a
 * different claim, and the one that matters when a result leaves the system.
 */
const TEST_DB = 'myvow_test'

function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}

process.env.DATABASE_URL = testDatabaseUrl()

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const queries = require('@/lib/analytics/queries')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

/** Shapes that must never appear anywhere in a result payload. */
const IDENTIFIER_SHAPES: RegExp[] = [
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i, // uuid
  /@[a-z0-9.-]+\.[a-z]{2,}/i, // email
]

beforeAll(async () => {
  const rows = (await prisma.$queryRawUnsafe('SELECT current_database()')) as {
    current_database: string
  }[]
  if (rows[0].current_database !== TEST_DB) {
    throw new Error(`Refusing to run: connected to "${rows[0].current_database}".`)
  }

  // Start from an empty database, whatever else ran first.
  //
  // These queries AGGREGATE across the whole schema, so unlike every other
  // integration suite they are sensitive to rows any earlier suite left in the
  // shared myvow_test -- a stray cohort can push a bucket over or under the
  // k-anonymity floor and flake the assertions below. Truncating here makes the
  // suite hermetic regardless of jest's file order. TRUNCATE fires only
  // statement-level TRUNCATE triggers, so it does not trip the BEFORE-DELETE
  // append-only guards on escrow_audit_trail / engagement_consents. The
  // current_database check above is what makes this safe to run.
  await prisma.$executeRawUnsafe(`
    DO $$
    DECLARE r RECORD;
    BEGIN
      FOR r IN
        SELECT tablename FROM pg_tables
        WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
      LOOP
        EXECUTE 'TRUNCATE TABLE ' || quote_ident(r.tablename) || ' RESTART IDENTITY CASCADE';
      END LOOP;
    END $$;
  `)

  // Seed above the suppression floor.
  //
  // Without this the test database is thin enough that every bucket is
  // withheld, and the "emits no identifier" assertions inspect an empty
  // payload -- passing while proving nothing. A visible bucket is what makes
  // them real.
  const counselor = await prisma.counselor.create({
    data: {
      providerType: 'PASTORAL_COACH',
      firstName: 'Analytics',
      lastName: 'Fixture',
      emailAddress: `analytics-${Date.now()}@test.invalid`,
      hourlyRateCents: 10_000,
      isApproved: true,
      approvedAt: new Date('2026-03-05T00:00:00Z'),
      stripeConnectAccountId: `acct_analytics_${Date.now()}`,
      payoutsEnabled: true,
    },
    select: { id: true },
  })

  const stamp = Date.now()
  await prisma.escrowTransaction.createMany({
    data: Array.from({ length: 15 }, (_, i) => ({
      subjectId: '22222222-2222-4222-8222-222222222222',
      counselorId: counselor.id,
      sourceCurrency: 'USD',
      targetCurrency: 'USD',
      grossAmountSourceCents: 10_000,
      grossAmountTargetCents: 10_000,
      platformFeeBps: 1700,
      platformTakeCents: 1_700,
      counselorPayoutCents: 8_300,
      gatewayPaymentRef: `pi_analytics_${stamp}_${i}`,
      status: 'RELEASED' as const,
      createdAt: new Date('2026-03-10T00:00:00Z'),
    })),
  })
}, 120000)

afterAll(async () => {
  await prisma.$disconnect()
})

describe('the query registry', () => {
  it('exposes a fixed, named set', () => {
    const names = queries.listQueries()
    expect(names.length).toBeGreaterThan(0)
    expect(names).toContain('escrow_outcomes_by_month')
  })

  // There is no free-text SQL surface and no column-name parameter. A general
  // query interface cannot be safely allowlisted, because the next query
  // nobody reviewed is the one that joins to a transcript.
  it('REGRESSION: refuses a query name it does not know', async () => {
    await expect(queries.runQuery('drop_everything')).rejects.toThrow(/unknown/i)
  })

  it('every registered query runs without error', async () => {
    for (const name of queries.listQueries()) {
      const result = await queries.runQuery(name)
      expect(Array.isArray(result.buckets)).toBe(true)
    }
  }, 120000)
})

describe('results carry no identifiers', () => {
  // Guards the tests below from passing vacuously. If every bucket were
  // suppressed the payload would be empty and "contains no uuid" would be
  // trivially true.
  it('at least one query emits a visible bucket, so the checks below inspect something', async () => {
    const result = await queries.runQuery('escrow_outcomes_by_month')
    expect(result.buckets.some((b: { suppressed: boolean }) => !b.suppressed)).toBe(true)
  }, 60000)

  // The claim that matters when a result leaves the system.
  it('REGRESSION: no query emits a uuid or an email address', async () => {
    for (const name of queries.listQueries()) {
      const result = await queries.runQuery(name)
      const payload = JSON.stringify(result)
      for (const shape of IDENTIFIER_SHAPES) {
        if (shape.test(payload)) {
          throw new Error(`Query ${name} emitted something matching ${shape}: ${payload.slice(0, 300)}`)
        }
      }
    }
  }, 120000)

  it('REGRESSION: no result key is subjectId', async () => {
    for (const name of queries.listQueries()) {
      const result = await queries.runQuery(name)
      const payload = JSON.stringify(result)
      expect(payload).not.toMatch(/subjectId/i)
    }
  }, 120000)

  // Safe Harbor permits year only for dates. Month is stricter than required
  // and avoids the argument; a full timestamp would be a violation.
  it('REGRESSION: any period key is month-grained, never a full timestamp', async () => {
    for (const name of queries.listQueries()) {
      const result = await queries.runQuery(name)
      for (const bucket of result.buckets) {
        expect(bucket.key).not.toMatch(/\d{2}:\d{2}:\d{2}/)
      }
    }
  }, 120000)
})

describe('suppression is applied', () => {
  it('every result reports how much was withheld', async () => {
    const result = await queries.runQuery('escrow_outcomes_by_month')
    expect(result.suppression).toBeDefined()
    expect(typeof result.suppression.withheld).toBe('number')
    expect(typeof result.suppression.total).toBe('number')
  }, 60000)

  // A bucket below the floor must be reported as withheld rather than shown.
  // With a small test dataset most buckets will be small, which makes this a
  // realistic check rather than a contrived one.
  it('REGRESSION: no emitted bucket has a count below the floor', async () => {
    const { MIN_COHORT_SIZE } = require('@/lib/analytics/suppression')
    for (const name of queries.listQueries()) {
      const result = await queries.runQuery(name)
      for (const bucket of result.buckets) {
        if (!bucket.suppressed) {
          expect(bucket.count).toBeGreaterThanOrEqual(MIN_COHORT_SIZE)
        } else {
          expect(bucket.count).toBeNull()
        }
      }
    }
  }, 120000)
})

// Marks this file a module rather than a global script, so its top-level
// names do not collide with the other integration suites under tsc.
export {}

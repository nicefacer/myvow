/**
 * @jest-environment node
 */

/**
 * The log that says who was told someone's name from an admin surface.
 *
 * case_access_events records a reveal from a clinical case;
 * identity_access_events records one from the user list, the reports, a church
 * roster or payroll (src/lib/identity-reveal.ts). The two are siblings and make
 * the same promise, and the promise is only worth something if the record cannot
 * be unwritten by the people it is about: staff with a database session,
 * removing the row that says they looked up somebody they had no business
 * looking up. Application code is no defence against that, so the guarantee is
 * a trigger, and a trigger can only be proved against a real database.
 *
 * This file exists because that table had no suite at all, which is how it came
 * to keep a guarantee its sibling had already lost. A FOR EACH ROW trigger is
 * never offered a TRUNCATE, so until
 * 20261027214040_remaining_append_only_logs_refuse_truncate the whole log could
 * be emptied in one statement -- the same hole
 * 20261027154735_append_only_logs_refuse_truncate had closed on
 * case_access_events hours earlier. Both refusals are asserted below, along
 * with the UPDATE and DELETE ones that were never tested here, and the insert
 * they must not break.
 *
 * What is NOT covered here: revealMemberIdentity itself, which has no test in
 * this tree. This suite is about the table's guarantees, not about the route
 * that writes to it.
 *
 * Every rejection is matched against the constraint or trigger message that
 * should have produced it, so a broken fixture cannot keep a test green by
 * failing the statement for some unrelated reason.
 *
 * Nothing is torn down. The rows written here cannot be deleted -- that is the
 * guarantee under test -- and they hold a Restrict foreign key on the staff
 * user, so removing that would fail too. Fixtures are keyed on Date.now() so
 * reruns accumulate rows rather than colliding on the unique email index.
 * `npm run test:db:reset` is what actually clears any of this, which also
 * matters because analytics-queries.integration.test.ts empties every table in
 * myvow_test in its own beforeAll regardless of file order.
 *
 * DATABASE_URL is repointed at myvow_test before PrismaClient is constructed,
 * because it reads the variable once at construction.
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

const RUN = Date.now()

const REASON = 'Payroll query raised by the finance team.'

let staffUserId: string
let subjectId: string

function accessEvent(overrides: Record<string, unknown> = {}) {
  return {
    subjectId,
    staffUserId,
    surface: 'payroll',
    reason: REASON,
    ipAddress: '203.0.113.7',
    userAgent: 'Mozilla/5.0',
    ...overrides,
  }
}

/** The narrowest shape of the raw-SQL escape hatch the TRUNCATE tests need. */
type RawClient = { $executeRawUnsafe(sql: string): Promise<number> }

/**
 * Runs statements in a transaction that never commits.
 *
 * Each caller asserts one of them is refused; the throw at the end is what
 * fails the test if none was. The rollback matters either way: TRUNCATE is
 * transactional in Postgres, so a missing guard shows up as a failing test here
 * rather than as an emptied myvow_test for every suite that follows.
 */
async function truncateAttempt(...statements: string[]): Promise<void> {
  await prisma.$transaction(async (tx: RawClient) => {
    for (const statement of statements) await tx.$executeRawUnsafe(statement)
    throw new Error(`Not refused: ${statements.join('; ')}`)
  })
}

beforeAll(async () => {
  const staff = await prisma.user.create({
    data: {
      email: `identity-access-staff-${RUN}@test.invalid`,
      firstName: 'Sam',
      lastName: 'Administrator',
      role: 'STAFF',
    },
    select: { id: true },
  })
  staffUserId = staff.id

  // The subject is a pseudonym and not a foreign key, so the member does not
  // have to exist for the table's own guarantees to be exercised. A real
  // member's subjectId is read from "User" by the reveal; a random uuid here
  // keeps this suite from depending on a second fixture it makes no claims
  // about.
  subjectId = crypto.randomUUID()
})

afterAll(async () => {
  // Deliberately no cleanup -- see the file header.
  await prisma.$disconnect()
})

describe('identity_access_events append-only trigger', () => {
  it('admits an insert', async () => {
    const event = await prisma.identityAccessEvent.create({ data: accessEvent() })

    expect(event.subjectId).toBe(subjectId)
    expect(event.staffUserId).toBe(staffUserId)
    expect(event.surface).toBe('payroll')
    expect(event.reason).toBe(REASON)
  })

  // Rewriting the reason is the realistic edit: the access happened, and the
  // account of why is the part somebody would want to improve afterwards. It is
  // also the only part a later investigation reads.
  it('refuses an edit to the stated reason', async () => {
    const event = await prisma.identityAccessEvent.create({ data: accessEvent() })

    await expect(
      prisma.identityAccessEvent.update({
        where: { id: event.id },
        data: { reason: 'A better sounding reason, written later.' },
      })
    ).rejects.toThrow(/append-only \(attempted UPDATE\)/)
  })

  it('refuses a delete', async () => {
    const event = await prisma.identityAccessEvent.create({ data: accessEvent() })

    await expect(
      prisma.identityAccessEvent.delete({ where: { id: event.id } })
    ).rejects.toThrow(/append-only \(attempted DELETE\)/)
  })

  /**
   * REGRESSION: the wipe the row-level guard could not see.
   *
   * The two refusals above are declared FOR EACH ROW, and Postgres fires only
   * statement-level triggers for a TRUNCATE. So the one statement that removes
   * every row at once was the one this table did not refuse, while its own
   * comment claimed "no exception at all".
   *
   * Unlike those refusals this one needs no row to exist, the guard being
   * statement-level. A row is inserted anyway so the count below has something
   * to prove.
   */
  it('refuses a TRUNCATE of the table', async () => {
    await prisma.identityAccessEvent.create({ data: accessEvent() })
    const before = await prisma.identityAccessEvent.count()
    expect(before).toBeGreaterThan(0)

    await expect(truncateAttempt('TRUNCATE "identity_access_events"')).rejects.toThrow(
      /identity_access_events is append-only \(attempted TRUNCATE\)/
    )

    expect(await prisma.identityAccessEvent.count()).toBe(before)
  })

  /**
   * The sideways route. "User" is truncatable, and the staffUserId foreign key
   * means a CASCADE from there reaches this table -- so a wipe never has to name
   * the log it is destroying. The guard fires for a cascaded truncation too, and
   * refusing it takes the whole statement down, so "User" keeps its rows.
   *
   * Matched without a table name: a cascade from "User" sweeps up every guarded
   * log, Postgres fires their triggers in name order, and the first refusal ends
   * the statement, so which one reports it is an accident of alphabet. The
   * counts are the claim.
   */
  it('refuses a TRUNCATE that reaches the log by cascade from "User"', async () => {
    await prisma.identityAccessEvent.create({ data: accessEvent() })
    const before = await prisma.identityAccessEvent.count()

    await expect(truncateAttempt('TRUNCATE "User" CASCADE')).rejects.toThrow(
      /is append-only \(attempted TRUNCATE\)/
    )

    expect(await prisma.identityAccessEvent.count()).toBe(before)
    expect(await prisma.user.count()).toBeGreaterThan(0)
  })
})

describe('identity_access_events stated reason', () => {
  it('refuses a reason too short to be one', async () => {
    await expect(
      prisma.identityAccessEvent.create({ data: accessEvent({ reason: 'because' }) })
    ).rejects.toThrow(/identity_access_events_reason_stated/)
  })

  // The CHECK counts the trimmed string, so padding cannot buy the floor at the
  // one layer no caller can be routed around.
  it('refuses a reason padded out to length with spaces', async () => {
    await expect(
      prisma.identityAccessEvent.create({ data: accessEvent({ reason: '   hi     ' }) })
    ).rejects.toThrow(/identity_access_events_reason_stated/)
  })

  /**
   * REGRESSION: padding is not only the ASCII space.
   *
   * The constraint was `length(btrim("reason")) >= 10`, and btrim with no
   * character set strips the ASCII space alone, so twelve tabs satisfied a
   * floor whose whole purpose is to refuse padding -- and so did twelve
   * no-break spaces, which is what a reason pasted out of a document arrives
   * as. The route was never the hole, because JS `.trim()` removes all of
   * them; the hole was that this constraint exists precisely for the callers
   * that do not go through the route, and for those it was checking almost
   * nothing.
   *
   * These are the same cases case-access-log.integration.test.ts asserts, and
   * that is the point: this table was created eight days after that floor was
   * raised and copied the version from before the fix, so for five weeks the
   * two reveal logs disagreed about what counts as a reason. See
   * 20261027221822_identity_access_reason_floor.
   *
   * Every case below is whitespace only, so each is a row that would have been
   * accepted as a stated reason and read back by an investigation as one.
   * Codepoints are written as escapes so the test names what it means and the
   * file stays plain ASCII.
   */
  it.each([
    ['tabs', 0x09],
    ['line feeds', 0x0a],
    ['vertical tabs', 0x0b],
    ['form feeds', 0x0c],
    ['carriage returns', 0x0d],
    ['no-break spaces', 0x00a0],
    ['en quads', 0x2000],
    ['narrow no-break spaces', 0x202f],
    ['ideographic spaces', 0x3000],
    ['byte order marks', 0xfeff],
  ])('refuses a reason made of twelve %s', async (_label, codePoint) => {
    await expect(
      prisma.identityAccessEvent.create({
        data: accessEvent({ reason: String.fromCodePoint(codePoint as number).repeat(12) }),
      })
    ).rejects.toThrow(/identity_access_events_reason_stated/)
  })

  // The other half of "matches .trim() exactly": the constraint trims the ends
  // and does not strip whitespace from the middle. A stripping check would put
  // "three words here" below the floor, so a reason the route accepted would
  // come back as a 500 from the database -- the same drift, reached from the
  // opposite side.
  it('admits a reason whose ten characters include interior spaces', async () => {
    const event = await prisma.identityAccessEvent.create({
      data: accessEvent({ reason: '  a b c d e f  ' }),
    })

    expect(event.reason).toBe('  a b c d e f  ')
  })
})

export {}

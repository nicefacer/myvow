/**
 * @jest-environment node
 */

/**
 * The log that says who was told a member's name.
 *
 * The reveal in src/lib/reviews/reveal.ts is only worth something if the record
 * it writes cannot be unwritten, and the people in a position to unwrite it are
 * exactly the people it is about: staff with a database session, deleting the
 * row that says they looked up a member they had no business looking up.
 * Application code is no defence against that -- a console, a script or a
 * caller written next year all reach the table directly -- so the guarantee has
 * to be a trigger, and a trigger can only be proved against a real database.
 *
 * Unlike business_associate_agreements, which admits a revocation because a
 * relationship genuinely can end, this table admits no mutation at all. "This
 * person read that name at that time" either happened or it did not, and no
 * later fact revises it. All three refusals are asserted below -- UPDATE,
 * DELETE and TRUNCATE -- and so is the insert they must not break.
 *
 * TRUNCATE is here because it was the hole: the UPDATE and DELETE guard is
 * declared FOR EACH ROW, and a row-level trigger never fires on a TRUNCATE, so
 * one statement emptied the whole log past a table whose comment claimed no
 * exception at all. 20261027154735_append_only_logs_refuse_truncate added the
 * statement-level guard these tests hold in place.
 *
 * The other thing only a real transaction can show is at the bottom: a reveal
 * whose log write fails returns no identity AND leaves no half-written row. A
 * mock can assert the ordering; only Postgres can demonstrate that the failing
 * insert takes the whole attempt with it.
 *
 * Every rejection is matched against the constraint or trigger message that
 * should have produced it, so a broken fixture cannot keep a test green by
 * failing the statement for some unrelated reason.
 *
 * Nothing is torn down. The rows written here cannot be deleted -- that is the
 * guarantee under test -- and they hold Restrict foreign keys on the review and
 * the staff user, so removing those would fail too. Fixtures are keyed on
 * Date.now() so reruns accumulate rows rather than colliding on the unique
 * email index. `npm run test:db:reset` is what actually clears any of this,
 * which also matters because analytics-queries.integration.test.ts truncates
 * every table in myvow_test in its own beforeAll regardless of file order.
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
// Required, not imported, and only after the repoint above: @/lib/reviews/reveal
// pulls in the @/lib/prisma singleton, which constructs PrismaClient at import
// time and reads DATABASE_URL once. A top-of-file `import` would be hoisted
// above the assignment and point the module under test at the development
// database.
const { revealIdentity } = require('@/lib/reviews/reveal')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

const RUN = Date.now()

const REASON = 'Safeguarding referral to the local authority.'

let memberId: string
let subjectId: string
let staffUserId: string
let reviewId: string

let memberSequence = 0

/**
 * A member with a case and a pending review, plus the ids a reveal needs.
 *
 * No users_phi row is created, so getIdentity takes the plaintext fallback it
 * still keeps for un-backfilled rows. That keeps this suite independent of
 * whether PHI keys are configured in the environment it runs in, which they are
 * not by default, while still exercising the real getIdentity rather than a
 * stand-in.
 */
async function disposableCase(
  options: { mirrorPseudonym?: boolean } = {}
): Promise<{
  memberId: string
  subjectId: string
  reviewId: string
}> {
  memberSequence += 1
  const member = await prisma.user.create({
    data: {
      email: `case-access-member-${RUN}-${memberSequence}@test.invalid`,
      firstName: 'Ada',
      lastName: 'Okonkwo',
    },
    select: { id: true, subjectId: true },
  })

  // covenant_case_profiles."subjectId" is a mirror and is still nullable, so
  // `mirrorPseudonym: false` reproduces a profile written before the mirror was
  // backfilled -- the case the reveal used to log a null pseudonym for.
  const profile = await prisma.covenantCaseProfile.create({
    data: {
      userId: member.id,
      subjectId: options.mirrorPseudonym === false ? null : member.subjectId,
    },
    select: { id: true },
  })

  const review = await prisma.humanReview.create({
    data: {
      caseProfileId: profile.id,
      submittedSummary: 'Fixture request, not a real case.',
      dueAt: new Date('2026-12-01T00:00:00Z'),
    },
    select: { id: true },
  })

  return { memberId: member.id, subjectId: member.subjectId, reviewId: review.id }
}

function accessEvent(overrides: Record<string, unknown> = {}) {
  return {
    reviewId,
    subjectId,
    staffUserId,
    reason: REASON,
    ipAddress: '203.0.113.7',
    userAgent: 'Mozilla/5.0',
    ...overrides,
  }
}

/** The narrowest shape of the raw-SQL escape hatch these tests need. */
type RawClient = { $executeRawUnsafe(sql: string): Promise<number> }

/**
 * Runs statements in a transaction that never commits.
 *
 * Every caller asserts that one of the statements is refused, and the throw at
 * the end is what fails the test if none was. Either way the transaction rolls
 * back, which is the point of doing it this way: TRUNCATE is transactional in
 * Postgres, so if one of these guards ever goes missing the statement below
 * puts every row back instead of emptying the shared myvow_test out from under
 * the suites that run after this one. A regression here reports as a test
 * failure and nothing worse.
 */
async function truncateAttempt(...statements: string[]): Promise<void> {
  await prisma.$transaction(async (tx: RawClient) => {
    for (const statement of statements) await tx.$executeRawUnsafe(statement)
    throw new Error(`Not refused: ${statements.join('; ')}`)
  })
}

beforeAll(async () => {
  const seeded = await disposableCase()
  memberId = seeded.memberId
  subjectId = seeded.subjectId
  reviewId = seeded.reviewId

  const staff = await prisma.user.create({
    data: {
      email: `case-access-staff-${RUN}@test.invalid`,
      firstName: 'Sam',
      lastName: 'Reviewer',
      role: 'STAFF',
    },
    select: { id: true },
  })
  staffUserId = staff.id
})

afterAll(async () => {
  // Deliberately no cleanup -- see the file header.
  await prisma.$disconnect()
})

describe('case_access_events append-only trigger', () => {
  it('admits an insert', async () => {
    const event = await prisma.caseAccessEvent.create({ data: accessEvent() })

    expect(event.reviewId).toBe(reviewId)
    expect(event.subjectId).toBe(subjectId)
    expect(event.staffUserId).toBe(staffUserId)
    expect(event.reason).toBe(REASON)
  })

  // Rewriting the reason is the realistic edit: the access happened, and the
  // account of why it happened is the part somebody would want to improve
  // afterwards. It is also the only part a later investigation reads.
  it('refuses an edit to the stated reason', async () => {
    const event = await prisma.caseAccessEvent.create({ data: accessEvent() })

    await expect(
      prisma.caseAccessEvent.update({
        where: { id: event.id },
        data: { reason: 'A better sounding reason, written later.' },
      })
    ).rejects.toThrow(/append-only \(attempted UPDATE\)/)
  })

  it('refuses a delete', async () => {
    const event = await prisma.caseAccessEvent.create({ data: accessEvent() })

    await expect(
      prisma.caseAccessEvent.delete({ where: { id: event.id } })
    ).rejects.toThrow(/append-only \(attempted DELETE\)/)
  })

  /**
   * REGRESSION: the wipe that the row-level guard could not see.
   *
   * The refusals above are declared FOR EACH ROW, and a row-level trigger is
   * never offered a TRUNCATE -- Postgres fires only statement-level triggers
   * for it. So the one statement that removes every row at once was the one
   * the table did not refuse, and the whole record of who was told which
   * member's name could be dropped in a single line by any session that could
   * write to it.
   *
   * Unlike those refusals, this one needs no row to exist: the guard is
   * statement-level, so an empty table is refused too. A row is inserted
   * anyway, so the count below has something to prove.
   */
  it('refuses a TRUNCATE of the table', async () => {
    await prisma.caseAccessEvent.create({ data: accessEvent() })
    const before = await prisma.caseAccessEvent.count()
    expect(before).toBeGreaterThan(0)

    await expect(truncateAttempt('TRUNCATE "case_access_events"')).rejects.toThrow(
      /append-only \(attempted TRUNCATE\)/
    )

    expect(await prisma.caseAccessEvent.count()).toBe(before)
  })

  /**
   * The sideways route. "User" is truncatable, and the log's staffUserId
   * foreign key means a CASCADE from there reaches this table -- so a wipe
   * never has to name the log it is destroying. Postgres fires the guard for a
   * cascaded truncation as well, and refusing it takes the whole statement
   * down, so "User" keeps its rows too.
   *
   * The message is matched without naming a table, unlike every other
   * assertion in this file. A cascade from "User" sweeps up all three guarded
   * logs, Postgres fires their triggers in name order, and the first refusal
   * ends the statement -- so which table reports it is an accident of
   * alphabet, and pinning it here would make this test fail the day a fourth
   * log is guarded. What the test is actually about is the two counts below.
   */
  it('refuses a TRUNCATE that reaches the log by cascade from "User"', async () => {
    await prisma.caseAccessEvent.create({ data: accessEvent() })
    const before = await prisma.caseAccessEvent.count()

    await expect(truncateAttempt('TRUNCATE "User" CASCADE')).rejects.toThrow(
      /is append-only \(attempted TRUNCATE\)/
    )

    expect(await prisma.caseAccessEvent.count()).toBe(before)
    expect(await prisma.user.count()).toBeGreaterThan(0)
  })

  /**
   * Why the guard is ENABLE ALWAYS and not merely enabled.
   *
   * session_replication_role = 'replica' tells Postgres to skip every
   * origin-only trigger, which made one extra line enough to walk past a
   * plain TRUNCATE guard without any DDL and without an error. An
   * ENABLE ALWAYS trigger fires in replica mode too, so the line buys nothing.
   *
   * set_config with its third argument true is SET LOCAL, so the setting
   * leaves with the transaction -- the same thing src/lib/rls.ts does for
   * app.user_id, and the reason it has to happen inside the transaction that
   * runs the statement.
   */
  it('refuses a TRUNCATE from a session that has asked for origin triggers to be skipped', async () => {
    await prisma.caseAccessEvent.create({ data: accessEvent() })
    const before = await prisma.caseAccessEvent.count()

    await expect(
      truncateAttempt(
        "SELECT set_config('session_replication_role', 'replica', true)",
        'TRUNCATE "case_access_events"'
      )
    ).rejects.toThrow(/append-only \(attempted TRUNCATE\)/)

    expect(await prisma.caseAccessEvent.count()).toBe(before)
  })
})

describe('case_access_events stated reason', () => {
  it('refuses a reason too short to be one', async () => {
    await expect(
      prisma.caseAccessEvent.create({ data: accessEvent({ reason: 'because' }) })
    ).rejects.toThrow(/case_access_events_reason_stated/)
  })

  // The CHECK counts the trimmed string, so padding cannot buy the floor at the
  // one layer that no caller can be routed around.
  it('refuses a reason padded out to length with spaces', async () => {
    await expect(
      prisma.caseAccessEvent.create({ data: accessEvent({ reason: '   hi     ' }) })
    ).rejects.toThrow(/case_access_events_reason_stated/)
  })

  /**
   * REGRESSION: padding is not only the ASCII space.
   *
   * The constraint was `length(btrim("reason")) >= 10`, and btrim with no
   * character set strips the ASCII space alone. Twelve tabs satisfied a floor
   * whose whole purpose is to refuse padding, and so did twelve non-breaking
   * spaces -- which is what a reason pasted out of a document arrives as. The
   * route was never the hole, because JS `.trim()` removes all of them; the
   * hole was that this constraint exists precisely for the callers that do not
   * go through the route, and for those it was checking almost nothing.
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
      prisma.caseAccessEvent.create({
        data: accessEvent({ reason: String.fromCodePoint(codePoint).repeat(12) }),
      })
    ).rejects.toThrow(/case_access_events_reason_stated/)
  })

  // The other half of "matches .trim() exactly": the constraint trims the ends
  // and does not strip whitespace from the middle. A stripping check would put
  // "three words here" below the floor, so a reason the route accepted would
  // come back as a 500 from the database -- the same drift, reached from the
  // opposite side.
  it('admits a reason whose ten characters include interior spaces', async () => {
    const event = await prisma.caseAccessEvent.create({
      data: accessEvent({ reason: '  a b c d e f  ' }),
    })

    expect(event.reason).toBe('  a b c d e f  ')
  })
})

describe('revealIdentity against the real database', () => {
  it('writes the access row and returns the three identity fields', async () => {
    const seeded = await disposableCase()

    const identity = await revealIdentity({
      reviewId: seeded.reviewId,
      staffUserId,
      reason: REASON,
      ipAddress: '203.0.113.7',
      userAgent: 'Mozilla/5.0',
    })

    expect(identity).toEqual({
      firstName: 'Ada',
      lastName: 'Okonkwo',
      email: expect.stringContaining('case-access-member-'),
    })

    const logged = await prisma.caseAccessEvent.findMany({
      where: { reviewId: seeded.reviewId },
      select: { subjectId: true, staffUserId: true, reason: true },
    })
    expect(logged).toEqual([
      { subjectId: seeded.subjectId, staffUserId, reason: REASON },
    ])
  })

  /**
   * REGRESSION: a case whose pseudonym mirror is empty still logs a pseudonym.
   *
   * The mirror on covenant_case_profiles is nullable and was what the reveal
   * used to read, so a profile written before the backfill produced a log row
   * with subjectId NULL -- a row the per-member accounting query never returns,
   * in a table whose point is that it returns every access. The authoritative
   * value lives on "User" and is NOT NULL, so there was never a case this could
   * not be filled for.
   *
   * Proved against Postgres rather than a mock because the column is now NOT
   * NULL: an implementation that read the mirror again would not merely log a
   * null here, it would fail the insert, and by this route's own design a
   * failed log write means no identity at all. Both halves are asserted.
   */
  it('REGRESSION: logs the member pseudonym for a case with no mirrored subjectId', async () => {
    const seeded = await disposableCase({ mirrorPseudonym: false })

    const identity = await revealIdentity({
      reviewId: seeded.reviewId,
      staffUserId,
      reason: REASON,
      ipAddress: null,
      userAgent: null,
    })

    expect(identity.firstName).toBe('Ada')

    const logged = await prisma.caseAccessEvent.findMany({
      where: { reviewId: seeded.reviewId },
      select: { subjectId: true },
    })
    expect(logged).toEqual([{ subjectId: seeded.subjectId }])

    // The accounting query the subjectId index exists to serve. Asserted
    // directly, because "the column is not null" and "the row is findable by
    // the member's pseudonym" are the same claim only if nothing else drifts.
    const byMember = await prisma.caseAccessEvent.count({
      where: { subjectId: seeded.subjectId },
    })
    expect(byMember).toBe(1)
  })

  /**
   * The guarantee the whole design rests on, proved where it can actually be
   * proved.
   *
   * The staff user named here does not exist, so the log insert violates its
   * foreign key -- a failure raised by the database inside the transaction,
   * which is the realistic shape of "the log write failed". What must follow is
   * that no name comes back and no partial row is left behind. A mock can show
   * the calls happened in the right order; only a real transaction can show
   * that the attempt left nothing at all.
   */
  it('REGRESSION: returns no identity and leaves no row when the log write fails', async () => {
    const seeded = await disposableCase()

    await expect(
      revealIdentity({
        reviewId: seeded.reviewId,
        staffUserId: 'no-such-staff-user',
        reason: REASON,
        ipAddress: null,
        userAgent: null,
      })
    ).rejects.toThrow(/[Ff]oreign key/)

    const surviving = await prisma.caseAccessEvent.count({
      where: { reviewId: seeded.reviewId },
    })
    expect(surviving).toBe(0)
  })

  it('refuses a reason below the floor without writing a row', async () => {
    const seeded = await disposableCase()

    await expect(
      revealIdentity({
        reviewId: seeded.reviewId,
        staffUserId,
        reason: 'because',
        ipAddress: null,
        userAgent: null,
      })
    ).rejects.toThrow(/stated reason/)

    const surviving = await prisma.caseAccessEvent.count({
      where: { reviewId: seeded.reviewId },
    })
    expect(surviving).toBe(0)
  })
})

/**
 * The member seeded in beforeAll is referenced by every fixture above through
 * its case profile, and this keeps that dependency honest: a seed that stopped
 * producing a real pseudonym would leave the subjectId assertions above
 * comparing a placeholder to itself and passing while proving nothing.
 */
describe('fixture preconditions', () => {
  it('seeds a member carrying a pseudonym', async () => {
    const member = await prisma.user.findUnique({
      where: { id: memberId },
      select: { subjectId: true },
    })
    expect(member.subjectId).toBe(subjectId)
    expect(subjectId).toMatch(/^[0-9a-f-]{36}$/)
  })
})

export {}

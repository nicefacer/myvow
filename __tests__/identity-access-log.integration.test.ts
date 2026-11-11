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
 * The writer is covered at the bottom. src/lib/identity-reveal.ts is the only
 * thing that writes to this table and had no test anywhere in the tree, which
 * left its two load-bearing decisions unproved: that the log row is written
 * FIRST and the name read SECOND inside one transaction, so a failed insert
 * yields no name rather than a name with no record of it; and that what comes
 * back is three fields chosen one at a time, never a spread of getIdentity's
 * Identity -- which carries the pseudonym and the phone number. A mock can
 * assert the calls happened in order; only a real transaction can show that a
 * failed log write left nothing behind.
 *
 * What is still NOT covered here: the HTTP routes that call it.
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
// Required, not imported, and only after the repoint above: @/lib/identity-reveal
// pulls in the @/lib/prisma singleton, which constructs PrismaClient at import
// time and reads DATABASE_URL once. A top-of-file `import` would be hoisted
// above the assignment and point the module under test at the development
// database.
const {
  revealMemberIdentity,
  REASON_MAX_LENGTH,
} = require('@/lib/identity-reveal')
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

let memberSequence = 0

/**
 * A member to be named, and the pseudonym the log must record for them.
 *
 * No users_phi row is created, so getIdentity takes the plaintext fallback it
 * still keeps for un-backfilled rows. That keeps this suite independent of
 * whether PHI keys are configured in the environment it runs in, while still
 * exercising the real getIdentity rather than a stand-in -- the same choice
 * case-access-log.integration.test.ts makes and for the same reason.
 */
async function disposableMember(): Promise<{ id: string; subjectId: string }> {
  memberSequence += 1
  return prisma.user.create({
    data: {
      email: `identity-access-member-${RUN}-${memberSequence}@test.invalid`,
      firstName: 'Ada',
      lastName: 'Okonkwo',
    },
    select: { id: true, subjectId: true },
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

/**
 * The writer, against the real database.
 *
 * src/lib/identity-reveal.ts is the only caller that writes this table, and
 * until this block existed nothing exercised it at all.
 */
describe('revealMemberIdentity against the real database', () => {
  it('writes the access row and returns the three identity fields', async () => {
    const member = await disposableMember()

    const identity = await revealMemberIdentity({
      userId: member.id,
      staffUserId,
      surface: 'payroll',
      reason: REASON,
      ipAddress: '203.0.113.7',
      userAgent: 'Mozilla/5.0',
    })

    expect(identity).toEqual({
      firstName: 'Ada',
      lastName: 'Okonkwo',
      email: expect.stringContaining('identity-access-member-'),
    })

    const logged = await prisma.identityAccessEvent.findMany({
      where: { subjectId: member.subjectId },
      select: { staffUserId: true, surface: true, reason: true, ipAddress: true },
    })
    expect(logged).toEqual([
      { staffUserId, surface: 'payroll', reason: REASON, ipAddress: '203.0.113.7' },
    ])
  })

  /**
   * The pairing the whole pseudonymisation scheme exists to keep apart.
   *
   * getIdentity returns an Identity carrying subjectId and the phone number;
   * RevealedIdentity is narrower on purpose, and identity-reveal.ts builds it
   * field by field with a comment saying a spread is how the pseudonym joins
   * the response silently the day getIdentity grows a field. toEqual above
   * would catch an extra key today, so this names the claim directly: whatever
   * else that function learns to return, a reveal answers with these three and
   * never with the token that stands in for the name.
   */
  it('REGRESSION: never returns the pseudonym or the phone number beside the name', async () => {
    const member = await disposableMember()

    const identity = await revealMemberIdentity({
      userId: member.id,
      staffUserId,
      surface: 'admin_users',
      reason: REASON,
      ipAddress: null,
      userAgent: null,
    })

    expect(Object.keys(identity).sort()).toEqual(['email', 'firstName', 'lastName'])
    expect(Object.values(identity)).not.toContain(member.subjectId)
  })

  // The pseudonym comes from "User", which is NOT NULL and generated for every
  // account, so the row can always be written and is always findable by the
  // index that answers "every time anybody was told who this person is".
  it('logs the pseudonym the accounting index is keyed on', async () => {
    const member = await disposableMember()

    await revealMemberIdentity({
      userId: member.id,
      staffUserId,
      surface: 'reports',
      reason: REASON,
      ipAddress: null,
      userAgent: null,
    })

    expect(await prisma.identityAccessEvent.count({ where: { subjectId: member.subjectId } })).toBe(1)
  })

  /**
   * The guarantee the whole design rests on, proved where it can be proved.
   *
   * The staff user named here does not exist, so the log insert violates its
   * foreign key -- a failure raised by the database inside the transaction,
   * which is the realistic shape of "the log write failed". What must follow is
   * that no name comes back and no partial row is left behind. Written the
   * other way round -- name first, log second -- this would have returned a
   * name while the record saying it was read rolled back.
   */
  it('REGRESSION: returns no identity and leaves no row when the log write fails', async () => {
    const member = await disposableMember()

    await expect(
      revealMemberIdentity({
        userId: member.id,
        staffUserId: 'no-such-staff-user',
        surface: 'payroll',
        reason: REASON,
        ipAddress: null,
        userAgent: null,
      })
    ).rejects.toThrow(/[Ff]oreign key/)

    expect(await prisma.identityAccessEvent.count({ where: { subjectId: member.subjectId } })).toBe(0)
  })

  // Refused before the database is touched at all, which is why there is no row
  // to look for afterwards -- asserted anyway, because "throws" and "wrote
  // nothing" are the same claim only if nothing else drifts.
  it('refuses a reason below the floor without writing a row', async () => {
    const member = await disposableMember()

    await expect(
      revealMemberIdentity({
        userId: member.id,
        staffUserId,
        surface: 'payroll',
        reason: 'because',
        ipAddress: null,
        userAgent: null,
      })
    ).rejects.toMatchObject({ name: 'RevealReasonError' })

    expect(await prisma.identityAccessEvent.count({ where: { subjectId: member.subjectId } })).toBe(0)
  })

  // The floor is measured after trimming, the way the CHECK measures it since
  // 20261027221822_identity_access_reason_floor. Twelve no-break spaces is a
  // reason the route's own Zod length check would have passed.
  it('refuses a reason made of padding, and stores a real one trimmed', async () => {
    const padded = await disposableMember()

    await expect(
      revealMemberIdentity({
        userId: padded.id,
        staffUserId,
        surface: 'payroll',
        reason: '\u00a0'.repeat(12),
        ipAddress: null,
        userAgent: null,
      })
    ).rejects.toMatchObject({ name: 'RevealReasonError' })
    expect(await prisma.identityAccessEvent.count({ where: { subjectId: padded.subjectId } })).toBe(0)

    const member = await disposableMember()
    await revealMemberIdentity({
      userId: member.id,
      staffUserId,
      surface: 'payroll',
      reason: `  ${REASON}  `,
      ipAddress: null,
      userAgent: null,
    })

    const [logged] = await prisma.identityAccessEvent.findMany({
      where: { subjectId: member.subjectId },
      select: { reason: true },
    })
    expect(logged.reason).toBe(REASON)
  })

  it('refuses a reason longer than the column holds, without writing a row', async () => {
    const member = await disposableMember()

    await expect(
      revealMemberIdentity({
        userId: member.id,
        staffUserId,
        surface: 'payroll',
        reason: 'a'.repeat(REASON_MAX_LENGTH + 1),
        ipAddress: null,
        userAgent: null,
      })
    ).rejects.toMatchObject({ name: 'RevealReasonError' })

    expect(await prisma.identityAccessEvent.count({ where: { subjectId: member.subjectId } })).toBe(0)
  })

  // Nobody to name, so nothing is logged. Raised inside the transaction, after
  // the lookup that resolves an account to its pseudonym and before anything is
  // written.
  it('refuses an unknown user, writing nothing', async () => {
    const before = await prisma.identityAccessEvent.count()

    await expect(
      revealMemberIdentity({
        userId: 'no-such-user',
        staffUserId,
        surface: 'payroll',
        reason: REASON,
        ipAddress: null,
        userAgent: null,
      })
    ).rejects.toMatchObject({ name: 'RevealUserNotFoundError' })

    expect(await prisma.identityAccessEvent.count()).toBe(before)
  })
})

export {}

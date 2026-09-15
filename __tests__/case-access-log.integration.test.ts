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
 * relationship genuinely can end, this table admits nothing at all. "This
 * person read that name at that time" either happened or it did not, and no
 * later fact revises it. Both refusals are asserted below, and so is the insert
 * they must not break.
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
async function disposableCase(): Promise<{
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

  const profile = await prisma.covenantCaseProfile.create({
    data: { userId: member.id, subjectId: member.subjectId },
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
 * its case profile, and this keeps that dependency honest: if the seed ever
 * stops producing a pseudonym, the subjectId assertions above would compare
 * null to null and pass while proving nothing.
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

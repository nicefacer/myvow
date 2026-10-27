/**
 * @jest-environment node
 */

/**
 * The durable history of who held a member's case, against a real Postgres.
 *
 * A release nulls the reviewer on the row -- the human_reviews CHECK requires
 * it -- so review_claim_events is the only record that a named reviewer held a
 * member's clinical case. Three things about it can only be shown against the
 * database, and they are the three that matter:
 *
 *  - that the event is written in the SAME transaction as the move. The proof
 *    is a failure injected into the insert by a test-only trigger: if the move
 *    is still visible afterwards, the event was not in its transaction, and a
 *    release could succeed while its only evidence was lost. A mock cannot show
 *    this; a mocked insert that throws proves nothing about what Postgres kept;
 *  - that the table is append-only, by trigger, for every UPDATE, DELETE and
 *    TRUNCATE. TRUNCATE is the one that was missing: the UPDATE and DELETE
 *    guard is FOR EACH ROW, and a row-level trigger never fires on a TRUNCATE,
 *    so the whole history could be dropped in one statement until
 *    20261027154735_append_only_logs_refuse_truncate;
 *  - that the CHECKs refuse a reason made of padding -- tabs, no-break spaces,
 *    ideographic spaces -- and a release that forgot whom it released.
 *
 * Nothing is torn down, for the reason case-access-log.integration.test.ts
 * gives: the rows cannot be deleted, and they hold Restrict foreign keys on the
 * reviews and users they name. Fixtures are keyed on Date.now(), and
 * `npm run test:db:reset` is what clears them.
 *
 * DATABASE_URL is repointed at myvow_test before anything that constructs a
 * PrismaClient is required.
 */
export {}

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
const { AsyncLocalStorage } = require('node:async_hooks')

const mockSessions = new AsyncLocalStorage()
jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => mockSessions.getStore() ?? null) }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))

const { PrismaClient } = require('@prisma/client')
const {
  claimReview,
  completeReview,
  cancelReview,
  releaseReview,
} = require('@/lib/reviews/transitions')
const { POST: claimRoute } = require('@/app/api/admin/reviews/[reviewId]/claim/route')
const { POST: cancelRoute } = require('@/app/api/admin/reviews/[reviewId]/cancel/route')
const { POST: releaseRoute } = require('@/app/api/admin/reviews/[reviewId]/release/route')
const { POST: withdrawRoute } = require('@/app/api/chatrestore/request-review/[reviewId]/withdraw/route')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

const RUN = Date.now()
const DUE_AT = new Date('2026-12-01T00:00:00Z')
const REASON = 'Reviewer on sick leave; the case is urgent.'

/** Tab, no-break space and ideographic space, built at runtime: this repo transliterates non-ASCII source. */
const TAB = String.fromCharCode(9)
const NBSP = String.fromCharCode(160)
const IDEOGRAPHIC = String.fromCharCode(12288)

let sequence = 0
let memberId: string
let memberEmail: string
let subjectId: string
let caseProfileId: string
let reviewerA: string
let reviewerB: string
let supervisor: string

async function user(label: string, role = 'MEMBER'): Promise<{ id: string; email: string; subjectId: string }> {
  sequence += 1
  const email = `claim-events-${label}-${RUN}-${sequence}@test.invalid`
  const created = await prisma.user.create({
    data: { email, firstName: 'Fixture', lastName: 'Person', role },
    select: { id: true, subjectId: true },
  })
  return { id: created.id, email, subjectId: created.subjectId }
}

async function waitingReview(): Promise<string> {
  const review = await prisma.humanReview.create({
    data: { caseProfileId, submittedSummary: 'fixture request, not a real ask', dueAt: DUE_AT },
    select: { id: true },
  })
  return review.id
}

async function claimedReview(holder: string): Promise<string> {
  const reviewId = await waitingReview()
  const claimed = await claimReview({ reviewId, reviewerId: holder })
  expect(claimed.ok).toBe(true)
  return reviewId
}

function eventsFor(reviewId: string) {
  return prisma.reviewClaimEvent.findMany({ where: { reviewId }, orderBy: { createdAt: 'asc' } })
}

/** The narrowest shape of the raw-SQL escape hatch the TRUNCATE tests need. */
type RawClient = { $executeRawUnsafe(sql: string): Promise<number> }

/**
 * Runs statements in a transaction that never commits.
 *
 * Each caller asserts one of them is refused; the throw at the end is what
 * fails the test if none was. The rollback matters either way: TRUNCATE is
 * transactional in Postgres, so a missing guard shows up as a failing test
 * here rather than as an emptied myvow_test for every suite that follows.
 */
async function truncateAttempt(...statements: string[]): Promise<void> {
  await prisma.$transaction(async (tx: RawClient) => {
    for (const statement of statements) await tx.$executeRawUnsafe(statement)
    throw new Error(`Not refused: ${statements.join('; ')}`)
  })
}

function request(body?: unknown): Request {
  return new Request('http://localhost/api/admin/reviews/x/y', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

function context(reviewId: string) {
  return { params: Promise.resolve({ reviewId }) }
}

function as(session: unknown, run: () => Promise<Response>): Promise<Response> {
  return mockSessions.run(session, run) as Promise<Response>
}

/**
 * Makes every insert into review_claim_events for one review fail, for the
 * length of `body`, and removes the trigger afterwards whatever happened.
 *
 * A trigger rather than a mock because the question is what Postgres kept.
 * Scoped by review id so nothing else writing to the table is affected. The id
 * is spliced into DDL, which cannot take bind parameters, so it is checked to be
 * a bare cuid first.
 */
async function withFailingEventInsert<T>(reviewId: string, body: () => Promise<T>): Promise<T> {
  if (!/^[a-z0-9]+$/.test(reviewId)) throw new Error(`unexpected review id ${reviewId}`)
  await prisma.$executeRawUnsafe(`
    CREATE OR REPLACE FUNCTION test_injected_review_claim_event_failure() RETURNS TRIGGER AS $fn$
    BEGIN
      RAISE EXCEPTION 'injected review_claim_events failure';
    END;
    $fn$ LANGUAGE plpgsql`)
  await prisma.$executeRawUnsafe(`
    CREATE TRIGGER test_injected_review_claim_event_failure
      BEFORE INSERT ON "review_claim_events"
      FOR EACH ROW WHEN (NEW."reviewId" = '${reviewId}')
      EXECUTE FUNCTION test_injected_review_claim_event_failure()`)
  try {
    return await body()
  } finally {
    await prisma.$executeRawUnsafe(
      'DROP TRIGGER IF EXISTS test_injected_review_claim_event_failure ON "review_claim_events"'
    )
  }
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) {
    throw new Error(`connected to ${rows[0].current_database}, refusing to write`)
  }

  const member = await user('member')
  memberId = member.id
  memberEmail = member.email
  subjectId = member.subjectId
  reviewerA = (await user('reviewer-a', 'STAFF')).id
  reviewerB = (await user('reviewer-b', 'STAFF')).id
  supervisor = (await user('supervisor', 'ADMIN')).id

  // The profile's own pseudonym mirror is left null on purpose: the event must
  // take the pseudonym from User, and a null here is what reading the mirror
  // would have written.
  const profile = await prisma.covenantCaseProfile.create({
    data: { userId: memberId, subjectId: null },
    select: { id: true },
  })
  caseProfileId = profile.id
})

afterAll(async () => {
  // Belt and braces: a test that died inside withFailingEventInsert's body
  // still ran its finally, but a trigger left behind would fail every later
  // suite that moves a case, so it is dropped once more by name.
  await prisma.$executeRawUnsafe(
    'DROP TRIGGER IF EXISTS test_injected_review_claim_event_failure ON "review_claim_events"'
  )
  await prisma.$executeRawUnsafe('DROP FUNCTION IF EXISTS test_injected_review_claim_event_failure()')
  // Deliberately no row cleanup -- see the file header.
  await prisma.$disconnect()
})

describe('each transition writes exactly one event', () => {
  it('records a claim, with the pseudonym from User and nobody previously holding it', async () => {
    const reviewId = await waitingReview()

    const result = await claimReview({ reviewId, reviewerId: reviewerA })
    expect(result.ok).toBe(true)

    const events = await eventsFor(reviewId)
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      kind: 'CLAIM',
      fromStatus: 'PENDING',
      actorKind: 'STAFF',
      staffUserId: reviewerA,
      previousHolderId: null,
      reason: null,
      subjectId,
    })
  })

  it('records a completion by the holder, without copying the answer', async () => {
    const reviewId = await claimedReview(reviewerA)

    const result = await completeReview({ reviewId, reviewerId: reviewerA, feedback: 'We spoke by phone.' })
    expect(result.ok).toBe(true)

    const events = await eventsFor(reviewId)
    expect(events.map((e: { kind: string }) => e.kind)).toEqual(['CLAIM', 'COMPLETE'])
    expect(events[1]).toMatchObject({
      fromStatus: 'CLAIMED',
      staffUserId: reviewerA,
      previousHolderId: reviewerA,
      reason: null,
    })
  })

  it('records a staff cancellation with its reason, and writes nothing to reviewerFeedback', async () => {
    const reviewId = await claimedReview(reviewerA)

    const res = await as({ user: { id: reviewerB, role: 'STAFF' } }, () =>
      cancelRoute(request({ reason: `${TAB}Superseded by a later request.${NBSP}` }), context(reviewId))
    )
    expect(res.status).toBe(200)

    const row = await prisma.humanReview.findUnique({ where: { id: reviewId } })
    expect(row.status).toBe('CANCELLED')
    expect(row.reviewerFeedback).toBeNull()
    // Cancelling keeps the holder on the row; the event records them too.
    expect(row.reviewerId).toBe(reviewerA)

    const events = await eventsFor(reviewId)
    expect(events.map((e: { kind: string }) => e.kind)).toEqual(['CLAIM', 'CANCEL'])
    expect(events[1]).toMatchObject({
      fromStatus: 'CLAIMED',
      actorKind: 'STAFF',
      staffUserId: reviewerB,
      previousHolderId: reviewerA,
      // Stored trimmed, by the same rule the CHECK measures with.
      reason: 'Superseded by a later request.',
    })
  })

  it('records a member withdrawal as the member, with no user id on the row', async () => {
    const reviewId = await waitingReview()

    const res = await as({ user: { id: memberId, email: memberEmail, role: 'USER' } }, () =>
      withdrawRoute(request(), context(reviewId))
    )
    expect(res.status).toBe(200)

    const events = await eventsFor(reviewId)
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      kind: 'CANCEL',
      fromStatus: 'PENDING',
      actorKind: 'MEMBER',
      staffUserId: null,
      previousHolderId: null,
      reason: null,
      subjectId,
    })
  })

  /**
   * The fact the table exists for. After the release the row names nobody,
   * and the event is the one place the released reviewer is still recorded.
   */
  it('records the previous holder of a released claim, which the row no longer names', async () => {
    const reviewId = await claimedReview(reviewerA)

    const res = await as({ user: { id: supervisor, role: 'ADMIN' } }, () =>
      releaseRoute(request({ reason: REASON }), context(reviewId))
    )
    expect(res.status).toBe(200)

    const row = await prisma.humanReview.findUnique({ where: { id: reviewId } })
    expect(row.status).toBe('PENDING')
    expect(row.reviewerId).toBeNull()

    const events = await eventsFor(reviewId)
    expect(events.map((e: { kind: string }) => e.kind)).toEqual(['CLAIM', 'RELEASE'])
    expect(events[1]).toMatchObject({
      fromStatus: 'CLAIMED',
      actorKind: 'STAFF',
      staffUserId: supervisor,
      previousHolderId: reviewerA,
      reason: REASON,
      subjectId,
    })

    // And the per-reviewer index answers "what was taken away from this person".
    const released = await prisma.reviewClaimEvent.findMany({
      where: { previousHolderId: reviewerA, kind: 'RELEASE', reviewId },
    })
    expect(released).toHaveLength(1)
  })

  it('writes no event for a refused move', async () => {
    const reviewId = await waitingReview()

    const refused = await releaseReview({ reviewId, actorId: supervisor, reason: REASON })
    expect(refused).toMatchObject({ ok: false, reason: 'ILLEGAL' })

    const tooShort = await cancelReview({
      reviewId,
      actor: { kind: 'STAFF', staffUserId: reviewerA },
      reason: `${NBSP.repeat(6)}short${IDEOGRAPHIC.repeat(6)}`,
    })
    expect(tooShort).toMatchObject({ ok: false, reason: 'REASON_INVALID' })

    expect(await eventsFor(reviewId)).toHaveLength(0)
    expect((await prisma.humanReview.findUnique({ where: { id: reviewId } })).status).toBe('PENDING')
  })
})

/**
 * The rollback proof. Each move is attempted while the database refuses the
 * event insert for that one review. The move must fail, and the row must be
 * exactly as it was: if the move were written outside the event's transaction,
 * it would still be there.
 */
describe('a move whose event cannot be written does not happen', () => {
  const injected = /injected review_claim_events failure/

  it('rolls back a claim', async () => {
    const reviewId = await waitingReview()

    await withFailingEventInsert(reviewId, async () => {
      await expect(claimReview({ reviewId, reviewerId: reviewerA })).rejects.toThrow(injected)
    })

    const row = await prisma.humanReview.findUnique({ where: { id: reviewId } })
    expect(row).toMatchObject({ status: 'PENDING', reviewerId: null, claimedAt: null })
    expect(await eventsFor(reviewId)).toHaveLength(0)
  })

  it('rolls back a completion, answer and all', async () => {
    const reviewId = await claimedReview(reviewerA)

    await withFailingEventInsert(reviewId, async () => {
      await expect(
        completeReview({ reviewId, reviewerId: reviewerA, feedback: 'An answer that must not land.' })
      ).rejects.toThrow(injected)
    })

    const row = await prisma.humanReview.findUnique({ where: { id: reviewId } })
    expect(row).toMatchObject({ status: 'CLAIMED', reviewerId: reviewerA, completedAt: null, reviewerFeedback: null })
    expect((await eventsFor(reviewId)).map((e: { kind: string }) => e.kind)).toEqual(['CLAIM'])
  })

  it('rolls back a staff cancellation', async () => {
    const reviewId = await waitingReview()

    await withFailingEventInsert(reviewId, async () => {
      await expect(
        cancelReview({ reviewId, actor: { kind: 'STAFF', staffUserId: reviewerA }, reason: REASON })
      ).rejects.toThrow(injected)
    })

    const row = await prisma.humanReview.findUnique({ where: { id: reviewId } })
    expect(row).toMatchObject({ status: 'PENDING', cancelledAt: null })
    expect(await eventsFor(reviewId)).toHaveLength(0)
  })

  it('rolls back a release, leaving the holder on the row', async () => {
    const reviewId = await claimedReview(reviewerA)
    const before = await prisma.humanReview.findUnique({ where: { id: reviewId } })

    await withFailingEventInsert(reviewId, async () => {
      await expect(releaseReview({ reviewId, actorId: supervisor, reason: REASON })).rejects.toThrow(injected)
    })

    const row = await prisma.humanReview.findUnique({ where: { id: reviewId } })
    expect(row).toMatchObject({ status: 'CLAIMED', reviewerId: reviewerA })
    expect(row.claimedAt).toEqual(before.claimedAt)
    expect((await eventsFor(reviewId)).map((e: { kind: string }) => e.kind)).toEqual(['CLAIM'])
  })

  it('answers a caller of the release route with a 500 and leaves the claim in place', async () => {
    const reviewId = await claimedReview(reviewerA)
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {})

    const res = await withFailingEventInsert(reviewId, () =>
      as({ user: { id: supervisor, role: 'ADMIN' } }, () =>
        releaseRoute(request({ reason: REASON }), context(reviewId))
      )
    )
    logged.mockRestore()

    expect(res.status).toBe(500)
    const row = await prisma.humanReview.findUnique({ where: { id: reviewId } })
    expect(row).toMatchObject({ status: 'CLAIMED', reviewerId: reviewerA })
  })
})

describe('review_claim_events is append-only', () => {
  const trigger = /review_claim_events is append-only/

  it('refuses an UPDATE to any column', async () => {
    const reviewId = await claimedReview(reviewerA)
    const [event] = await eventsFor(reviewId)

    await expect(
      prisma.reviewClaimEvent.update({ where: { id: event.id }, data: { staffUserId: reviewerB } })
    ).rejects.toThrow(trigger)
    await expect(
      prisma.$executeRaw`UPDATE "review_claim_events" SET "createdAt" = now() WHERE "id" = ${event.id}::uuid`
    ).rejects.toThrow(trigger)

    expect((await eventsFor(reviewId))[0]).toEqual(event)
  })

  it('refuses a DELETE, singly or in bulk', async () => {
    const reviewId = await claimedReview(reviewerA)
    const [event] = await eventsFor(reviewId)

    await expect(prisma.reviewClaimEvent.delete({ where: { id: event.id } })).rejects.toThrow(trigger)
    await expect(prisma.reviewClaimEvent.deleteMany({ where: { reviewId } })).rejects.toThrow(trigger)

    expect(await eventsFor(reviewId)).toHaveLength(1)
  })

  /**
   * Erasing the record of a released claim is the realistic misuse: a
   * reviewer with a database session deleting the row that says their case was
   * taken away. It must fail like any other delete.
   */
  it('refuses to delete a RELEASE row', async () => {
    const reviewId = await claimedReview(reviewerA)
    await releaseReview({ reviewId, actorId: supervisor, reason: REASON })
    const release = (await eventsFor(reviewId)).find((e: { kind: string }) => e.kind === 'RELEASE')

    await expect(
      prisma.$executeRaw`DELETE FROM "review_claim_events" WHERE "id" = ${release.id}::uuid`
    ).rejects.toThrow(trigger)
  })

  /**
   * REGRESSION: the statement the row-level guard above never sees.
   *
   * Postgres offers a TRUNCATE only to statement-level triggers, so the two
   * refusals above -- both FOR EACH ROW -- let it through. One line emptied
   * every claim, completion, cancellation and release this table exists to
   * remember, which is the only record that a named reviewer ever held a
   * member's clinical case.
   *
   * No row is needed for this one, because the guard is statement-level: an
   * empty table is refused too. The claim below is here so the count has
   * something to prove.
   */
  it('refuses a TRUNCATE of the table', async () => {
    const reviewId = await claimedReview(reviewerA)
    const before = await prisma.reviewClaimEvent.count()
    expect(await eventsFor(reviewId)).toHaveLength(1)

    await expect(truncateAttempt('TRUNCATE "review_claim_events"')).rejects.toThrow(
      /review_claim_events is append-only \(attempted TRUNCATE\)/
    )

    expect(await prisma.reviewClaimEvent.count()).toBe(before)
  })

  /**
   * And the route that never names this table: human_reviews is truncatable,
   * and the reviewId foreign key means a CASCADE from there arrives here.
   * Postgres fires the guard for a cascaded truncation as well, and the
   * refusal takes the whole statement with it, so human_reviews keeps its rows
   * too.
   *
   * The refusal is matched without a table name, unlike the one above.
   * case_access_events hangs off human_reviews as well, Postgres fires the
   * guards in trigger-name order, and the first refusal ends the statement --
   * so the table that reports it is an accident of alphabet rather than
   * anything this test means to assert. The counts are the claim.
   */
  it('refuses a TRUNCATE that reaches the table by cascade from human_reviews', async () => {
    await claimedReview(reviewerA)
    const before = await prisma.reviewClaimEvent.count()

    await expect(truncateAttempt('TRUNCATE "human_reviews" CASCADE')).rejects.toThrow(
      /is append-only \(attempted TRUNCATE\)/
    )

    expect(await prisma.reviewClaimEvent.count()).toBe(before)
    expect(await prisma.humanReview.count()).toBeGreaterThan(0)
  })
})

/**
 * The CHECKs, asked directly with inserts the application would never send --
 * which is the point: a script or a console is exactly the caller that skips
 * the application.
 */
describe('the constraints on an event row', () => {
  let pendingReview: string

  beforeAll(async () => {
    pendingReview = await waitingReview()
  })

  function staffCancel(overrides: Record<string, unknown> = {}) {
    return prisma.reviewClaimEvent.create({
      data: {
        reviewId: pendingReview,
        subjectId,
        kind: 'CANCEL',
        fromStatus: 'PENDING',
        actorKind: 'STAFF',
        staffUserId: reviewerA,
        previousHolderId: null,
        reason: REASON,
        ...overrides,
      },
    })
  }

  const reasonCheck = /review_claim_events_reason_stated/

  it('admits a well-formed staff cancellation', async () => {
    await expect(staffCancel()).resolves.toMatchObject({ kind: 'CANCEL' })
  })

  it.each([
    ['spaces', ' '.repeat(12)],
    ['tabs', TAB.repeat(12)],
    ['no-break spaces', NBSP.repeat(12)],
    ['ideographic spaces', IDEOGRAPHIC.repeat(12)],
    ['mixed padding', `${TAB}${NBSP}${IDEOGRAPHIC} `.repeat(4)],
  ])('refuses a reason made only of %s', async (_label, reason) => {
    // Twelve codepoints of padding, counted as codepoints -- the floor is ten.
    expect(Array.from(reason).length).toBeGreaterThanOrEqual(12)
    await expect(staffCancel({ reason })).rejects.toThrow(reasonCheck)
  })

  it('refuses a short reason padded out to length', async () => {
    const reason = `${NBSP.repeat(5)}short${TAB.repeat(5)}`
    expect(Array.from(reason)).toHaveLength(15)
    await expect(staffCancel({ reason })).rejects.toThrow(reasonCheck)
  })

  it('refuses a staff cancellation or release with no reason at all', async () => {
    await expect(staffCancel({ reason: null })).rejects.toThrow(reasonCheck)
    await expect(
      staffCancel({ kind: 'RELEASE', fromStatus: 'CLAIMED', previousHolderId: reviewerB, reason: null })
    ).rejects.toThrow(reasonCheck)
  })

  it('refuses a reason on a claim', async () => {
    await expect(staffCancel({ kind: 'CLAIM' })).rejects.toThrow(reasonCheck)
  })

  // A member's own words never enter a table that cannot be erased.
  it('admits a member withdrawal with no reason, and refuses one with any', async () => {
    await expect(
      staffCancel({ actorKind: 'MEMBER', staffUserId: null, reason: null })
    ).resolves.toMatchObject({ actorKind: 'MEMBER' })
    await expect(
      staffCancel({ actorKind: 'MEMBER', staffUserId: null, reason: 'We talked it through ourselves.' })
    ).rejects.toThrow(reasonCheck)
  })

  it('admits an account-deletion withdrawal from a claimed case, and nothing else from it', async () => {
    const claimedId = await claimedReview(reviewerA)
    const base = {
      reviewId: claimedId,
      subjectId,
      kind: 'CANCEL',
      fromStatus: 'CLAIMED',
      actorKind: 'ACCOUNT_DELETION',
      staffUserId: null,
      previousHolderId: reviewerA,
      reason: null,
    }
    await expect(prisma.reviewClaimEvent.create({ data: base })).resolves.toMatchObject({
      actorKind: 'ACCOUNT_DELETION',
    })
    await expect(
      prisma.reviewClaimEvent.create({ data: { ...base, kind: 'RELEASE' } })
    ).rejects.toThrow(/review_claim_events_actor_agrees/)
    await expect(
      prisma.reviewClaimEvent.create({ data: { ...base, staffUserId: reviewerB } })
    ).rejects.toThrow(/review_claim_events_actor_agrees/)
    await expect(
      prisma.reviewClaimEvent.create({ data: { ...base, reason: REASON } })
    ).rejects.toThrow(reasonCheck)
  })

  it('refuses a release that does not name who was released', async () => {
    await expect(
      staffCancel({ kind: 'RELEASE', fromStatus: 'CLAIMED', previousHolderId: null })
    ).rejects.toThrow(/review_claim_events_holder_agrees/)
  })

  it('refuses a release from any state but CLAIMED', async () => {
    await expect(staffCancel({ kind: 'RELEASE' })).rejects.toThrow(/review_claim_events_from_status_agrees/)
  })

  it('refuses a member row that carries a user id, and a staff row without one', async () => {
    await expect(staffCancel({ actorKind: 'MEMBER' })).rejects.toThrow(/review_claim_events_actor_agrees/)
    await expect(staffCancel({ staffUserId: null })).rejects.toThrow(/review_claim_events_actor_agrees/)
  })

  it('refuses a completion by anybody but the holder', async () => {
    await expect(
      staffCancel({
        kind: 'COMPLETE',
        fromStatus: 'CLAIMED',
        previousHolderId: reviewerB,
        reason: null,
      })
    ).rejects.toThrow(/review_claim_events_completed_by_holder/)
  })
})

/**
 * The race protection, unchanged by the transaction around it: two reviewers
 * claiming at once still produce one claim -- and exactly one CLAIM event, so
 * the history cannot say two people held the case.
 */
describe('races, with the event table in the transaction', () => {
  it('lets exactly one of two simultaneous claims land, with one event', async () => {
    const reviewId = await waitingReview()

    const responses = await Promise.all([
      as({ user: { id: reviewerA, role: 'STAFF' } }, () => claimRoute(request(), context(reviewId))),
      as({ user: { id: reviewerB, role: 'STAFF' } }, () => claimRoute(request(), context(reviewId))),
    ])

    expect(responses.map((r: Response) => r.status).sort()).toEqual([200, 409])
    const events = await eventsFor(reviewId)
    expect(events).toHaveLength(1)
    const row = await prisma.humanReview.findUnique({ where: { id: reviewId } })
    expect(events[0].staffUserId).toBe(row.reviewerId)
  })

  it('lets exactly one of two simultaneous releases land, with one event', async () => {
    const reviewId = await claimedReview(reviewerA)

    const responses = await Promise.all([
      as({ user: { id: supervisor, role: 'ADMIN' } }, () =>
        releaseRoute(request({ reason: REASON }), context(reviewId))
      ),
      as({ user: { id: supervisor, role: 'SUPER_ADMIN' } }, () =>
        releaseRoute(request({ reason: REASON }), context(reviewId))
      ),
    ])

    expect(responses.map((r: Response) => r.status).sort()).toEqual([200, 409])
    const releases = (await eventsFor(reviewId)).filter((e: { kind: string }) => e.kind === 'RELEASE')
    expect(releases).toHaveLength(1)
    expect(releases[0].previousHolderId).toBe(reviewerA)
  })
})

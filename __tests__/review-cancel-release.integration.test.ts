/**
 * @jest-environment node
 */

/**
 * Cancelling and releasing, against a real Postgres and its real CHECK.
 *
 * The mocked suite in review-cancel-release-route.test.ts can assert the shape
 * of the query these routes send. It cannot assert the two things that actually
 * decide whether they are safe:
 *
 *  - that the row each one writes is a shape `human_reviews_status_fields_agree`
 *    admits. The constraint looks at one row and refuses any state whose columns
 *    contradict it, and a `data` object that reads correctly in a mock can still
 *    be a row the database rejects at 3am on a real case. So the exact writes
 *    are also fired as raw SQL inside a transaction that is rolled back, which
 *    asks the constraint directly rather than asking the ORM;
 *  - that the guarded `where` genuinely serialises two callers. A mock has no
 *    rows and therefore no race: a route that read the status, decided, and then
 *    wrote by id alone passes every mocked case.
 *
 * DATABASE_URL is repointed at myvow_test before the routes are required,
 * because @/lib/prisma constructs its PrismaClient at import time and reads it
 * once.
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

// Held per call chain rather than in one mutable variable: the race below has
// two requests in flight at once, and a module-level session would hand both of
// them the same caller.
const mockSessions = new AsyncLocalStorage()
jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => mockSessions.getStore() ?? null) }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))

const { PrismaClient } = require('@prisma/client')
const { POST: claim } = require('@/app/api/admin/reviews/[reviewId]/claim/route')
const { POST: cancel } = require('@/app/api/admin/reviews/[reviewId]/cancel/route')
const { POST: release } = require('@/app/api/admin/reviews/[reviewId]/release/route')
const { POST: withdraw } = require('@/app/api/chatrestore/request-review/[reviewId]/withdraw/route')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

const RUN = Date.now()

/** A release now needs a stated reason of at least ten characters. */
const RELEASE_REASON = 'Reviewer is on leave; case must move.'
const DUE_AT = new Date('2026-05-06T00:00:00Z')

let caseProfileId: string
let memberId: string
let memberEmail: string
let otherMemberId: string
const reviewerIds: string[] = []
let supervisorId: string

async function disposableUser(label: string): Promise<{ id: string; email: string }> {
  const email = `review-cancel-${label}-${RUN}@test.invalid`
  const user = await prisma.user.create({
    data: { email, firstName: 'Fixture', lastName: 'Member' },
    select: { id: true },
  })
  return { id: user.id, email }
}

async function waitingReview(): Promise<string> {
  const review = await prisma.humanReview.create({
    data: {
      caseProfileId,
      submittedSummary: 'fixture request, not a real ask for review',
      dueAt: DUE_AT,
    },
    select: { id: true },
  })
  return review.id
}

function request(body?: unknown): Request {
  return new Request('http://localhost/api/admin/reviews/x/cancel', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

function context(reviewId: string) {
  return { params: Promise.resolve({ reviewId }) }
}

/**
 * Annotated as returning a Response because the handlers arrive through
 * `require` and are therefore `any`; without it every `res.status` below is an
 * access on `unknown` and the suite typechecks only by accident.
 */
function as(session: unknown, run: () => Promise<Response>): Promise<Response> {
  return mockSessions.run(session, run) as Promise<Response>
}

const asStaff = (id: string, run: () => Promise<Response>) =>
  as({ user: { id, role: 'STAFF' } }, run)
const asSupervisor = (id: string, run: () => Promise<Response>) =>
  as({ user: { id, role: 'ADMIN' } }, run)
const asMember = (id: string, email: string, run: () => Promise<Response>) =>
  as({ user: { id, email, role: 'USER' } }, run)

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) {
    throw new Error(`connected to ${rows[0].current_database}, refusing to write`)
  }

  const member = await disposableUser('member')
  memberId = member.id
  memberEmail = member.email
  otherMemberId = (await disposableUser('other-member')).id
  reviewerIds.push((await disposableUser('reviewer-a')).id)
  reviewerIds.push((await disposableUser('reviewer-b')).id)
  supervisorId = (await disposableUser('supervisor')).id

  const profile = await prisma.covenantCaseProfile.create({
    data: { userId: memberId },
    select: { id: true },
  })
  caseProfileId = profile.id
})

afterAll(async () => {
  // No row cleanup. Every claim, completion, cancellation and release now
  // writes a review_claim_events row in the same transaction, and that table is
  // append-only by trigger with Restrict foreign keys on the review and on the
  // staff users it names -- so neither the reviews nor the users here can be
  // deleted, which is the guarantee working. Fixture emails are keyed on RUN,
  // so reruns accumulate rather than collide; `npm run test:db:reset` clears
  // them.
  await prisma.$disconnect()
})

/**
 * The constraint, asked directly.
 *
 * Every statement here runs inside a transaction that is then rolled back, so
 * nothing this describe block writes survives it -- including the rows it has to
 * create to have something to update. What is being tested is the database's
 * answer, not the ORM's: `cancelReview` and `releaseReview` each write one
 * `data` object, and these are those objects spelled as the SQL they become.
 */
describe('the shapes these transitions write, against human_reviews_status_fields_agree', () => {
  class Rollback extends Error {}

  /**
   * Runs `body` inside a transaction and always rolls it back.
   *
   * Returns whether the constraint admitted the statements, so a test can assert
   * "refused" as easily as "admitted" -- and a refusal is reported as `false`
   * rather than as a thrown error, because a test that distinguished a check
   * violation from a typo in its own SQL by catching everything would pass on
   * the typo.
   */
  async function admitted(body: (tx: any, reviewId: string) => Promise<void>): Promise<boolean> {
    try {
      await prisma.$transaction(async (tx: any) => {
        const review = await tx.humanReview.create({
          data: {
            caseProfileId,
            submittedSummary: 'fixture row, rolled back',
            dueAt: DUE_AT,
          },
          select: { id: true },
        })
        await body(tx, review.id)
        throw new Rollback()
      })
      return true
    } catch (error) {
      if (error instanceof Rollback) return true
      const message = String((error as Error)?.message ?? '')
      if (message.includes('human_reviews_status_fields_agree')) return false
      throw error
    }
  }

  // The cancel write, from PENDING: status and cancelledAt, nothing else.
  it('admits a cancellation of a waiting case', async () => {
    await expect(
      admitted(async (tx, id) => {
        await tx.$executeRaw`UPDATE "human_reviews"
          SET "status" = 'CANCELLED', "cancelledAt" = now() WHERE "id" = ${id}`
      })
    ).resolves.toBe(true)
  })

  /**
   * The cancel write, from CLAIMED -- and the reason cancelling costs nothing.
   * The CHECK's CANCELLED branch permits `reviewerId` and `claimedAt` to stay on
   * the row, so a reviewer who opened a case stays named on it after it is
   * withdrawn. If this ever stops being true, the cancel route has to start
   * losing evidence and the comment promising it does not is a lie.
   */
  it('admits a cancellation that keeps the reviewer and the claim time', async () => {
    await expect(
      admitted(async (tx, id) => {
        await tx.$executeRaw`UPDATE "human_reviews"
          SET "status" = 'CLAIMED', "reviewerId" = ${reviewerIds[0]}, "claimedAt" = now()
          WHERE "id" = ${id}`
        await tx.$executeRaw`UPDATE "human_reviews"
          SET "status" = 'CANCELLED', "cancelledAt" = now() WHERE "id" = ${id}`
        const row = await tx.humanReview.findUnique({ where: { id } })
        expect(row.reviewerId).toBe(reviewerIds[0])
        expect(row.claimedAt).not.toBeNull()
      })
    ).resolves.toBe(true)
  })

  // The release write: PENDING with both columns nulled.
  it('admits a release that nulls the reviewer and the claim time', async () => {
    await expect(
      admitted(async (tx, id) => {
        await tx.$executeRaw`UPDATE "human_reviews"
          SET "status" = 'CLAIMED', "reviewerId" = ${reviewerIds[0]}, "claimedAt" = now()
          WHERE "id" = ${id}`
        await tx.$executeRaw`UPDATE "human_reviews"
          SET "status" = 'PENDING', "reviewerId" = NULL, "claimedAt" = NULL WHERE "id" = ${id}`
      })
    ).resolves.toBe(true)
  })

  /**
   * The release that was not written, proved to be the reason it was not.
   *
   * Nulling only one of the two columns, or neither, is the obvious shortcut --
   * "put it back in the queue but keep who had it" is what anybody would want.
   * The database refuses it, which is why `releaseReview` has to destroy that
   * record on the row and why review_claim_events exists to carry it instead.
   */
  it('refuses a released case that still names its reviewer', async () => {
    await expect(
      admitted(async (tx, id) => {
        await tx.$executeRaw`UPDATE "human_reviews"
          SET "status" = 'CLAIMED', "reviewerId" = ${reviewerIds[0]}, "claimedAt" = now()
          WHERE "id" = ${id}`
        await tx.$executeRaw`UPDATE "human_reviews"
          SET "status" = 'PENDING', "claimedAt" = NULL WHERE "id" = ${id}`
      })
    ).resolves.toBe(false)
  })

  /**
   * The failure the CHECK's two terminal branches exist for: a row that claims
   * to be both answered and withdrawn. `cancelReview` cannot produce it -- the
   * transition table refuses COMPLETED -> CANCELLED before it writes -- and this
   * is the proof that the database would refuse it too if anything ever got past
   * that table.
   */
  it('refuses a cancelled case that still says it was completed', async () => {
    await expect(
      admitted(async (tx, id) => {
        await tx.$executeRaw`UPDATE "human_reviews"
          SET "status" = 'COMPLETED', "reviewerId" = ${reviewerIds[0]},
              "claimedAt" = now(), "completedAt" = now()
          WHERE "id" = ${id}`
        await tx.$executeRaw`UPDATE "human_reviews"
          SET "status" = 'CANCELLED', "cancelledAt" = now() WHERE "id" = ${id}`
      })
    ).resolves.toBe(false)
  })
})

describe('staff cancelling a case', () => {
  it('takes a waiting case out of the queue without answering it', async () => {
    const reviewId = await waitingReview()

    const res = await asStaff(reviewerIds[0], () =>
      cancel(request({ reason: 'Member called; already resolved.' }), context(reviewId))
    )
    expect(res.status).toBe(200)

    const row = await prisma.humanReview.findUnique({ where: { id: reviewId } })
    expect(row.status).toBe('CANCELLED')
    expect(row.cancelledAt).not.toBeNull()
    expect(row.completedAt).toBeNull()
    // The thing that separates this from the workaround it replaces: nobody is
    // recorded as having answered the member.
    expect(row.reviewerFeedback).toBeNull()
  })

  it('keeps the reviewer who had opened it named on the row', async () => {
    const reviewId = await waitingReview()
    const [holder] = reviewerIds

    await asStaff(holder, () => claim(request(), context(reviewId)))
    const claimedAt = (await prisma.humanReview.findUnique({ where: { id: reviewId } })).claimedAt

    const res = await asSupervisor(supervisorId, () =>
      cancel(request({ reason: 'Duplicate of a later request.' }), context(reviewId))
    )
    expect(res.status).toBe(200)

    const row = await prisma.humanReview.findUnique({ where: { id: reviewId } })
    expect(row.status).toBe('CANCELLED')
    expect(row.reviewerId).toBe(holder)
    expect(row.claimedAt).toEqual(claimedAt)
  })

  it('writes the reason to the event and the audit log, and not onto the case', async () => {
    const reviewId = await waitingReview()

    await asStaff(reviewerIds[0], () =>
      cancel(request({ reason: 'Superseded by a later request.' }), context(reviewId))
    )

    const row = await prisma.humanReview.findUnique({ where: { id: reviewId } })
    expect(row.reviewerFeedback).toBeNull()
    expect(row.submittedSummary).toBe('fixture request, not a real ask for review')

    const entry = await prisma.auditLog.findFirst({
      where: { entity: 'HumanReview', entityId: reviewId },
      orderBy: { createdAt: 'desc' },
    })
    // `AuditLog.changes` is a text column, so what comes back is the JSON
    // logAudit wrote rather than an object.
    expect(entry.userId).toBe(reviewerIds[0])
    expect(JSON.parse(entry.changes).cancelReason.new).toBe('Superseded by a later request.')

    // The durable record, which the audit line is now only a mirror of.
    const event = await prisma.reviewClaimEvent.findFirst({ where: { reviewId, kind: 'CANCEL' } })
    expect(event.reason).toBe('Superseded by a later request.')
    expect(event.staffUserId).toBe(reviewerIds[0])
  })

  it('refuses to cancel a case that was already answered', async () => {
    const reviewId = await waitingReview()
    const [holder] = reviewerIds

    await asStaff(holder, () => claim(request(), context(reviewId)))
    const completed = require('@/app/api/admin/reviews/[reviewId]/complete/route')
    await asStaff(holder, () =>
      completed.POST(request({ reviewerFeedback: 'We spoke by phone.' }), context(reviewId))
    )

    const res = await asStaff(holder, () =>
      cancel(request({ reason: 'Changed my mind.' }), context(reviewId))
    )
    expect(res.status).toBe(409)

    const row = await prisma.humanReview.findUnique({ where: { id: reviewId } })
    expect(row.status).toBe('COMPLETED')
    expect(row.reviewerFeedback).toBe('We spoke by phone.')
  })
})

describe('a member withdrawing their own request', () => {
  it('withdraws a request nobody has picked up', async () => {
    const reviewId = await waitingReview()

    const res = await asMember(memberId, memberEmail, () =>
      withdraw(request(), context(reviewId))
    )
    expect(res.status).toBe(200)

    const row = await prisma.humanReview.findUnique({ where: { id: reviewId } })
    expect(row.status).toBe('CANCELLED')
    expect(row.cancelledAt).not.toBeNull()
  })

  it('cannot touch a case that is not theirs, and is told nothing about it', async () => {
    const reviewId = await waitingReview()
    const intruder = await disposableUser(`intruder-${Math.random().toString(36).slice(2, 8)}`)

    const res = await asMember(intruder.id, intruder.email, () =>
      withdraw(request(), context(reviewId))
    )
    expect(res.status).toBe(404)

    const row = await prisma.humanReview.findUnique({ where: { id: reviewId } })
    expect(row.status).toBe('PENDING')

    await prisma.user.deleteMany({ where: { id: intruder.id } })
  })

  it('cannot pull a case out from under the reviewer holding it', async () => {
    const reviewId = await waitingReview()
    const [holder] = reviewerIds

    await asStaff(holder, () => claim(request(), context(reviewId)))

    const res = await asMember(memberId, memberEmail, () =>
      withdraw(request(), context(reviewId))
    )
    expect(res.status).toBe(409)

    const row = await prisma.humanReview.findUnique({ where: { id: reviewId } })
    expect(row.status).toBe('CLAIMED')
    expect(row.reviewerId).toBe(holder)
  })
})

describe('releasing an abandoned claim', () => {
  /**
   * The whole point, end to end: a claim that nobody is working becomes a case
   * another reviewer can take. Before this route existed the second claim below
   * was impossible without somebody writing an UPDATE by hand, and the member
   * waited for as long as that took.
   */
  it('puts the case back where a different reviewer can claim it', async () => {
    const reviewId = await waitingReview()
    const [abandoner, next] = reviewerIds

    await asStaff(abandoner, () => claim(request(), context(reviewId)))

    const released = await asSupervisor(supervisorId, () =>
      release(request({ reason: RELEASE_REASON }), context(reviewId))
    )
    expect(released.status).toBe(200)

    const afterRelease = await prisma.humanReview.findUnique({ where: { id: reviewId } })
    expect(afterRelease.status).toBe('PENDING')
    expect(afterRelease.reviewerId).toBeNull()
    expect(afterRelease.claimedAt).toBeNull()

    const retaken = await asStaff(next, () => claim(request(), context(reviewId)))
    expect(retaken.status).toBe(200)
    expect((await prisma.humanReview.findUnique({ where: { id: reviewId } })).reviewerId).toBe(next)
  })

  /**
   * The columns the release nulls are the row's only record that a named
   * reviewer had this member's case open. The durable carrier of that fact is
   * the RELEASE event (asserted in review-claim-events.integration.test.ts);
   * the audit line mirrors it, and it too has to name both people.
   */
  it('records the released holder and the supervisor who released them', async () => {
    const reviewId = await waitingReview()
    const [holder] = reviewerIds

    await asStaff(holder, () => claim(request(), context(reviewId)))
    await asSupervisor(supervisorId, () => release(request({ reason: RELEASE_REASON }), context(reviewId)))

    const entry = await prisma.auditLog.findFirst({
      where: { entity: 'HumanReview', entityId: reviewId },
      orderBy: { createdAt: 'desc' },
    })
    expect(entry.userId).toBe(supervisorId)
    expect(JSON.parse(entry.changes).reviewerId).toEqual({ old: holder, new: null })
  })

  it('refuses the holder themselves, and leaves the claim alone', async () => {
    const reviewId = await waitingReview()
    const [holder] = reviewerIds

    await asStaff(holder, () => claim(request(), context(reviewId)))

    const res = await asStaff(holder, () => release(request({ reason: RELEASE_REASON }), context(reviewId)))
    expect(res.status).toBe(401)

    const row = await prisma.humanReview.findUnique({ where: { id: reviewId } })
    expect(row.status).toBe('CLAIMED')
    expect(row.reviewerId).toBe(holder)
  })

  it('refuses to release a case that was already answered', async () => {
    const reviewId = await waitingReview()
    const [holder] = reviewerIds
    const completed = require('@/app/api/admin/reviews/[reviewId]/complete/route')

    await asStaff(holder, () => claim(request(), context(reviewId)))
    await asStaff(holder, () =>
      completed.POST(request({ reviewerFeedback: 'Answered.' }), context(reviewId))
    )

    const res = await asSupervisor(supervisorId, () => release(request({ reason: RELEASE_REASON }), context(reviewId)))
    expect(res.status).toBe(409)

    const row = await prisma.humanReview.findUnique({ where: { id: reviewId } })
    expect(row.status).toBe('COMPLETED')
    expect(row.reviewerFeedback).toBe('Answered.')
  })
})

/**
 * The races, which are the reason the expected state is in the `where` of each
 * UPDATE rather than in an `if` above it.
 *
 * The outcome asserted is "exactly one of them happened", not which -- both
 * orderings are legitimate and which occurs depends on how the connections
 * interleave. A test that pinned one would be pinning the scheduler.
 */
describe('a cancellation racing a claim', () => {
  /**
   * Not "exactly one of them", deliberately. Claiming and cancelling are not
   * mutually exclusive -- CLAIMED -> CANCELLED is a legal move -- so if the
   * claim commits before the cancellation reads, both are told they succeeded
   * and both are telling the truth. What must never happen is a cancellation
   * being told it succeeded while the row says otherwise, or the reverse: a
   * reviewer holding a case that has quietly been withdrawn underneath them.
   */
  it('never tells a caller it landed a write the row does not show', async () => {
    const reviewId = await waitingReview()
    const [reviewer] = reviewerIds

    const [claimed, cancelled] = await Promise.all([
      asStaff(reviewer, () => claim(request(), context(reviewId))),
      asStaff(supervisorId, () =>
        cancel(request({ reason: 'Superseded.' }), context(reviewId))
      ),
    ])

    const row = await prisma.humanReview.findUnique({ where: { id: reviewId } })

    if (cancelled.status === 200) {
      expect(row.status).toBe('CANCELLED')
      expect(row.cancelledAt).not.toBeNull()
      // If the claim landed first, the reviewer who briefly held it stays named
      // on the row: cancelling never clears that.
      if (claimed.status === 200) expect(row.reviewerId).toBe(reviewer)
    } else {
      // A cancellation that did not land is told so rather than silently doing
      // nothing, which is the whole purpose of pinning the status in the where.
      expect(cancelled.status).toBe(409)
      expect(row.status).toBe('CLAIMED')
      expect(row.reviewerId).toBe(reviewer)
      expect(row.cancelledAt).toBeNull()
    }
  })

  /**
   * Two staff cancelling the same case at once, which *is* mutually exclusive.
   * With the status pinned in the `where`, the second UPDATE re-evaluates after
   * the first commits, matches nothing and says so. Without it -- by id alone --
   * both would be told they cancelled the case.
   */
  it('lets exactly one of two simultaneous cancellations land', async () => {
    const reviewId = await waitingReview()

    const responses = await Promise.all([
      asStaff(reviewerIds[0], () => cancel(request({ reason: 'First cancellation.' }), context(reviewId))),
      asStaff(reviewerIds[1], () => cancel(request({ reason: 'Second cancellation.' }), context(reviewId))),
    ])

    expect(responses.filter((res: Response) => res.status === 200)).toHaveLength(1)
    expect(responses.filter((res: Response) => res.status === 409)).toHaveLength(1)
  })

  it('lets exactly one of two simultaneous releases land', async () => {
    const reviewId = await waitingReview()
    const [holder] = reviewerIds

    await asStaff(holder, () => claim(request(), context(reviewId)))

    const responses = await Promise.all([
      asSupervisor(supervisorId, () => release(request({ reason: RELEASE_REASON }), context(reviewId))),
      asSupervisor(supervisorId, () => release(request({ reason: RELEASE_REASON }), context(reviewId))),
    ])

    expect(responses.filter((res: Response) => res.status === 200)).toHaveLength(1)
    expect(responses.filter((res: Response) => res.status === 409)).toHaveLength(1)

    const row = await prisma.humanReview.findUnique({ where: { id: reviewId } })
    expect(row.status).toBe('PENDING')
    expect(row.reviewerId).toBeNull()
  })
})

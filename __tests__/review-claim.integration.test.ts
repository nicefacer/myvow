/**
 * @jest-environment node
 */

/**
 * Two reviewers pressing "claim" at the same instant, against a real Postgres.
 *
 * This is the assertion the mocked suite in review-claim-route.test.ts cannot
 * make. There, `updateMany` returns whatever the test says it returns, so a
 * route that read the status, decided, and then wrote by id alone would pass
 * every case in that file -- the mock has no rows and therefore no race. The
 * failure being guarded against is two reviewers both believing they own a
 * member's case: one writes an answer, the other writes over it, and the member
 * gets whichever survived. Only a database can be asked whether the query shape
 * actually prevents that.
 *
 * The outcome asserted is "exactly one wins", not "the second one is refused
 * for reason X". Both orderings are legitimate and which one occurs depends on
 * how the two connections interleave: if both reads land before either write,
 * the second UPDATE matches no rows; if the second read lands after the first
 * write commits, the transition table refuses it before it writes at all. A
 * test that pinned one of those would be pinning the scheduler.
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

/**
 * The session is held per call chain rather than in one mutable variable.
 *
 * A module-level `currentSession` is the usual pattern in these suites and it
 * cannot express this test: both claims are in flight at once, so a single
 * variable would hand both of them the same reviewer and the race would be one
 * person racing themselves. AsyncLocalStorage follows each request through its
 * awaits, which is exactly the property two concurrent handlers need.
 */
const mockSessions = new AsyncLocalStorage()
jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => mockSessions.getStore() ?? null) }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))

const { PrismaClient } = require('@prisma/client')
const { POST: claim } = require('@/app/api/admin/reviews/[reviewId]/claim/route')
const { POST: complete } = require('@/app/api/admin/reviews/[reviewId]/complete/route')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

const RUN = Date.now()

// "dueAt" is NOT NULL with no default, so every fixture row carries one. A
// fixed value rather than a computed deadline: nothing here is about the SLA.
const DUE_AT = new Date('2026-05-06T00:00:00Z')

let caseProfileId: string
let memberId: string
const reviewerIds: string[] = []

async function disposableUser(label: string): Promise<string> {
  const user = await prisma.user.create({
    data: {
      email: `review-claim-${label}-${RUN}@test.invalid`,
      firstName: 'Fixture',
      lastName: 'Member',
    },
    select: { id: true },
  })
  return user.id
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
  return new Request('http://localhost/api/admin/reviews/x/claim', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

function context(reviewId: string) {
  return { params: Promise.resolve({ reviewId }) }
}

/**
 * Annotated as returning a Response because the route handlers arrive through
 * `require` and are therefore `any`. Without it every `res.status` below is an
 * access on `unknown` and the suite typechecks only by accident.
 */
function asReviewer(reviewerId: string, run: () => Promise<Response>): Promise<Response> {
  return mockSessions.run({ user: { id: reviewerId, role: 'STAFF' } }, run) as Promise<Response>
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) {
    throw new Error(`connected to ${rows[0].current_database}, refusing to write`)
  }

  memberId = await disposableUser('member')
  reviewerIds.push(await disposableUser('reviewer-a'))
  reviewerIds.push(await disposableUser('reviewer-b'))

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

describe('two reviewers claiming the same case at once', () => {
  it('lets exactly one of them have it', async () => {
    const reviewId = await waitingReview()
    const [first, second] = reviewerIds

    const responses = await Promise.all([
      asReviewer(first, () => claim(request(), context(reviewId))),
      asReviewer(second, () => claim(request(), context(reviewId))),
    ])

    const won = responses.filter((res: Response) => res.status === 200)
    const lost = responses.filter((res: Response) => res.status === 409)
    expect(won).toHaveLength(1)
    expect(lost).toHaveLength(1)

    // And the row agrees with the winner. Counting the responses alone would
    // pass against a route that refused one caller and then failed to write for
    // the other, which is a case nobody holds rather than a case one person
    // holds.
    const winner = await won[0].json()
    const row = await prisma.humanReview.findUnique({ where: { id: reviewId } })
    expect(row.status).toBe('CLAIMED')
    expect(row.reviewerId).toBe(winner.reviewerId)
    expect(reviewerIds).toContain(row.reviewerId)
    expect(row.claimedAt).not.toBeNull()
  })

  it('refuses a later claim on a case that is already held', async () => {
    const reviewId = await waitingReview()
    const [first, second] = reviewerIds

    const taken = await asReviewer(first, () => claim(request(), context(reviewId)))
    expect(taken.status).toBe(200)

    const refused = await asReviewer(second, () => claim(request(), context(reviewId)))
    expect(refused.status).toBe(409)

    const row = await prisma.humanReview.findUnique({ where: { id: reviewId } })
    expect(row.reviewerId).toBe(first)
  })
})

describe('completing a claimed case', () => {
  /**
   * The regression the old POST /api/admin/reviews carried, proved against the
   * real columns: a case claimed at one moment and answered at another must
   * come out of the completion still recording the first moment and the person
   * who was there for it.
   */
  it('keeps the original claim time and claimant', async () => {
    const reviewId = await waitingReview()
    const [holder] = reviewerIds

    const claimed = await asReviewer(holder, () => claim(request(), context(reviewId)))
    expect(claimed.status).toBe(200)
    const claimedAt = (await prisma.humanReview.findUnique({ where: { id: reviewId } })).claimedAt

    const answered = await asReviewer(holder, () =>
      complete(request({ reviewerFeedback: 'We spoke by phone this morning.' }), context(reviewId))
    )
    expect(answered.status).toBe(200)

    const row = await prisma.humanReview.findUnique({ where: { id: reviewId } })
    expect(row.status).toBe('COMPLETED')
    expect(row.reviewerId).toBe(holder)
    expect(row.claimedAt).toEqual(claimedAt)
    expect(row.completedAt).not.toBeNull()
    expect(row.completedAt.getTime()).toBeGreaterThanOrEqual(claimedAt.getTime())
    expect(row.reviewerFeedback).toBe('We spoke by phone this morning.')
  })

  // PENDING -> COMPLETED is refused by the transition table, and this proves it
  // is refused before the write rather than by the CHECK afterwards: the row is
  // untouched, not merely the response an error.
  it('refuses a case nobody claimed and leaves it in the queue', async () => {
    const reviewId = await waitingReview()
    const [holder] = reviewerIds

    const res = await asReviewer(holder, () =>
      complete(request({ reviewerFeedback: 'Answered without reading it.' }), context(reviewId))
    )
    expect(res.status).toBe(409)

    const row = await prisma.humanReview.findUnique({ where: { id: reviewId } })
    expect(row.status).toBe('PENDING')
    expect(row.reviewerFeedback).toBeNull()
  })

  it('refuses an answer from a reviewer who does not hold the case', async () => {
    const reviewId = await waitingReview()
    const [holder, other] = reviewerIds

    await asReviewer(holder, () => claim(request(), context(reviewId)))

    const res = await asReviewer(other, () =>
      complete(request({ reviewerFeedback: 'Answering somebody else s case.' }), context(reviewId))
    )
    expect(res.status).toBe(409)
    await expect(res.json()).resolves.toMatchObject({ heldBy: holder })

    const row = await prisma.humanReview.findUnique({ where: { id: reviewId } })
    expect(row.status).toBe('CLAIMED')
    expect(row.reviewerFeedback).toBeNull()
  })

  it('refuses to answer a case twice', async () => {
    const reviewId = await waitingReview()
    const [holder] = reviewerIds

    await asReviewer(holder, () => claim(request(), context(reviewId)))
    await asReviewer(holder, () =>
      complete(request({ reviewerFeedback: 'The first answer.' }), context(reviewId))
    )

    const again = await asReviewer(holder, () =>
      complete(request({ reviewerFeedback: 'A different answer.' }), context(reviewId))
    )
    expect(again.status).toBe(409)

    const row = await prisma.humanReview.findUnique({ where: { id: reviewId } })
    expect(row.reviewerFeedback).toBe('The first answer.')
  })
})

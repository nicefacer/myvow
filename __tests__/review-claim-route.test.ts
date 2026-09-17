/**
 * The two endpoints that move a case through the queue.
 *
 * `@/lib/reviews/status` has held the transition table since the status enum
 * landed, and until now it was wired to nothing: the only thing constraining a
 * live write was the database CHECK, and that sees one row at a time. It refuses
 * shapes, not transitions -- a caller completing a case nobody ever claimed is
 * refused because `claimedAt` would be null, but a caller cancelling a completed
 * case is admitted the moment it also nulls `completedAt`. These routes are
 * where the transition table finally decides anything, so what is asserted here
 * is that they consult it before they write, and that they do not write when it
 * says no.
 *
 * The second thing asserted is the shape of the update. The expected status
 * belongs in the `where` of the UPDATE, not in an `if` above it: a claim that
 * reads PENDING, decides it may proceed, and then writes by id alone is two
 * statements with a gap between them, and two reviewers pressing the button in
 * that gap both come away believing they own a case. The concurrency itself is
 * pinned against a real database in review-claim.integration.test.ts; what this
 * file pins is that the query being sent is the one that makes that test's
 * outcome possible.
 */
jest.mock('next-auth', () => ({ getServerSession: jest.fn() }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))
/*
 * The transitions run inside `prisma.$transaction(fn)`; the mock hands the
 * callback this same object as its transaction client. Whether the event write
 * really shares the UPDATE's transaction is proved against Postgres in
 * review-claim-events.integration.test.ts, not here.
 */
jest.mock('@/lib/prisma', () => {
  const prisma: Record<string, unknown> = {
    humanReview: { findUnique: jest.fn(), updateMany: jest.fn() },
    reviewClaimEvent: { create: jest.fn() },
  }
  prisma.$transaction = jest.fn(async (fn: (tx: unknown) => unknown) => fn(prisma))
  return { prisma }
})

import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { FEEDBACK_MAX_LENGTH } from '@/lib/reviews/transitions'
import { POST as claim } from '@/app/api/admin/reviews/[reviewId]/claim/route'
import { POST as complete } from '@/app/api/admin/reviews/[reviewId]/complete/route'

const REVIEW_ID = 'rev-1'
const HOLDER = 'staff-holder'
const OTHER = 'staff-other'
const SUBJECT = '0f0f0f0f-1111-2222-3333-444444444444'

const findUnique = () => prisma.humanReview.findUnique as jest.Mock
const updateMany = () => prisma.humanReview.updateMany as jest.Mock

function params() {
  return { params: Promise.resolve({ reviewId: REVIEW_ID }) }
}

function request(body?: unknown): Request {
  return new Request(`http://localhost/api/admin/reviews/${REVIEW_ID}/claim`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

function signedInAs(id: string, role = 'STAFF') {
  ;(getServerSession as jest.Mock).mockResolvedValue({ user: { id, role } })
}

/**
 * The row as the routes' own `select` returns it, plus whatever the case under
 * test needs. Spelled out rather than partial: `reviewerId` is nullable and a
 * fixture that omits it hands the ownership check `undefined`, which compares
 * unequal to every staff id and would make the holder test pass for the wrong
 * reason.
 */
function row(overrides: Record<string, unknown> = {}) {
  return {
    id: REVIEW_ID,
    status: 'PENDING' as const,
    reviewerId: null as string | null,
    claimedAt: null as Date | null,
    completedAt: null as Date | null,
    cancelledAt: null as Date | null,
    caseProfile: { userId: 'member-1', user: { subjectId: SUBJECT } },
    ...overrides,
  }
}

beforeEach(() => {
  jest.clearAllMocks()
  updateMany().mockResolvedValue({ count: 1 })
  // Reset, not just cleared: a test that makes the insert fail must not leak
  // that failure into the next one.
  ;(prisma.reviewClaimEvent.create as jest.Mock).mockReset().mockResolvedValue({})
})

describe('POST /api/admin/reviews/[reviewId]/claim', () => {
  it('refuses a caller who is not staff, before reading anything', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue({ user: { id: 'member', role: 'USER' } })

    const res = await claim(request(), params())

    expect(res.status).toBe(401)
    expect(findUnique()).not.toHaveBeenCalled()
    expect(updateMany()).not.toHaveBeenCalled()
  })

  it('refuses a caller with no session at all', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue(null)

    const res = await claim(request(), params())

    expect(res.status).toBe(401)
    expect(updateMany()).not.toHaveBeenCalled()
  })

  /**
   * The half of `staffUserIdFrom` nothing pinned: a staff role with no user id.
   *
   * The id is not decoration on this route -- it becomes `reviewerId` on the
   * row. A session shaped like this that was let through would claim a member's
   * case on behalf of nobody, and the database would refuse the write against
   * the CHECK's CLAIMED branch. The reviewer would then see a 500 for what is
   * actually a sign-in problem, on a case they now believe is theirs.
   */
  it('refuses a staff role that carries no user id', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue({ user: { role: 'ADMIN' } })

    const res = await claim(request(), params())

    expect(res.status).toBe(401)
    expect(findUnique()).not.toHaveBeenCalled()
    expect(updateMany()).not.toHaveBeenCalled()
  })

  /**
   * Without a catch this fell through to Next's default error page: no `error`
   * key, so both existing clients -- which read `payload?.error` -- show a
   * reviewer nothing at all, and no tagged line to find the request by.
   */
  it('answers 500 with an error key when the database throws', async () => {
    signedInAs(HOLDER)
    findUnique().mockRejectedValue(new Error('pool exhausted'))
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {})

    const res = await claim(request(), params())

    expect(res.status).toBe(500)
    await expect(res.json()).resolves.toHaveProperty('error')
    expect(logged).toHaveBeenCalled()
    logged.mockRestore()
  })

  it('is a 404 for a review that does not exist', async () => {
    signedInAs(HOLDER)
    findUnique().mockResolvedValue(null)

    const res = await claim(request(), params())

    expect(res.status).toBe(404)
    expect(updateMany()).not.toHaveBeenCalled()
  })

  // The claim itself, and the only assertion in this file that describes the
  // query rather than the answer: the status the route read is carried into the
  // `where`, so the row is only moved if it is still in that state when the
  // UPDATE reaches it.
  it('pins the expected status in the where of the update', async () => {
    signedInAs(HOLDER)
    findUnique().mockResolvedValue(row())

    const res = await claim(request(), params())

    expect(res.status).toBe(200)
    const call = updateMany().mock.calls[0][0]
    expect(call.where).toMatchObject({ id: REVIEW_ID, status: 'PENDING' })
    expect(call.data.status).toBe('CLAIMED')
    expect(call.data.reviewerId).toBe(HOLDER)
    expect(call.data.claimedAt).toBeInstanceOf(Date)
    // Checked by absence as well as by presence, the way the completion test
    // below does it. Field-by-field assertions pass a `data` that also carried a
    // stray `completedAt` or `cancelledAt` -- and either of those on a claim is
    // a row the CHECK refuses outright, or worse, a case that reads as answered
    // the moment somebody relaxes the constraint.
    expect(call.data).not.toHaveProperty('completedAt')
    expect(call.data).not.toHaveProperty('cancelledAt')
    expect(call.data).not.toHaveProperty('reviewerFeedback')
  })

  // The transition table, not the CHECK. A completed case has a reviewer and a
  // claim time already, so an update that set CLAIMED and a fresh claimedAt
  // would satisfy the database perfectly while un-answering a member.
  it('refuses to claim a completed case and writes nothing', async () => {
    signedInAs(OTHER)
    findUnique().mockResolvedValue(
      row({ status: 'COMPLETED', reviewerId: HOLDER, claimedAt: new Date(), completedAt: new Date() })
    )

    const res = await claim(request(), params())

    expect(res.status).toBe(409)
    expect(updateMany()).not.toHaveBeenCalled()
  })

  it('refuses to claim a cancelled case', async () => {
    signedInAs(HOLDER)
    findUnique().mockResolvedValue(row({ status: 'CANCELLED' }))

    const res = await claim(request(), params())

    expect(res.status).toBe(409)
    expect(updateMany()).not.toHaveBeenCalled()
  })

  it('refuses to claim a case another reviewer already holds', async () => {
    signedInAs(OTHER)
    findUnique().mockResolvedValue(row({ status: 'CLAIMED', reviewerId: HOLDER, claimedAt: new Date() }))

    const res = await claim(request(), params())

    expect(res.status).toBe(409)
    expect(updateMany()).not.toHaveBeenCalled()
  })

  // The losing half of a race. The route read PENDING, so the transition was
  // legal when it looked; by the time the UPDATE landed somebody else held the
  // case and it matched no rows. The caller has to be told it missed, because
  // the alternative is two reviewers working the same case.
  it('tells a claim that matched no rows that it lost', async () => {
    signedInAs(OTHER)
    findUnique()
      .mockResolvedValueOnce(row())
      .mockResolvedValueOnce(row({ status: 'CLAIMED', reviewerId: HOLDER, claimedAt: new Date() }))
    updateMany().mockResolvedValue({ count: 0 })

    const res = await claim(request(), params())

    expect(res.status).toBe(409)
    await expect(res.json()).resolves.toMatchObject({ status: 'CLAIMED' })
  })
})

describe('POST /api/admin/reviews/[reviewId]/complete', () => {
  const claimed = () =>
    row({ status: 'CLAIMED', reviewerId: HOLDER, claimedAt: new Date('2026-09-01T00:00:00Z') })

  it('refuses a caller who is not staff', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue({ user: { id: 'member', role: 'USER' } })

    const res = await complete(request({ reviewerFeedback: 'anything' }), params())

    expect(res.status).toBe(401)
    expect(updateMany()).not.toHaveBeenCalled()
  })

  it('refuses an empty or over-long answer without writing', async () => {
    signedInAs(HOLDER)
    findUnique().mockResolvedValue(claimed())

    const empty = await complete(request({ reviewerFeedback: '   ' }), params())
    expect(empty.status).toBe(400)

    const huge = await complete(
      request({ reviewerFeedback: 'x'.repeat(FEEDBACK_MAX_LENGTH + 1) }),
      params()
    )
    expect(huge.status).toBe(400)

    expect(updateMany()).not.toHaveBeenCalled()
  })

  /**
   * The regression this task exists to close.
   *
   * The endpoint being replaced stamped `claimedAt` and `reviewerId` on every
   * completion. That was harmless only while nothing could claim: with a claim
   * route in place, a case taken on Monday and answered on Friday would come
   * out of it claimed on Friday by whoever pressed the button, and the record of
   * who actually held the case for four days would be gone. Neither column may
   * appear in the update.
   */
  it('never restamps the claim when it completes', async () => {
    signedInAs(HOLDER)
    findUnique().mockResolvedValue(claimed())

    const res = await complete(request({ reviewerFeedback: 'We spoke by phone.' }), params())

    expect(res.status).toBe(200)
    const call = updateMany().mock.calls[0][0]
    expect(call.data).not.toHaveProperty('claimedAt')
    expect(call.data).not.toHaveProperty('reviewerId')
    expect(call.data.status).toBe('COMPLETED')
    expect(call.data.completedAt).toBeInstanceOf(Date)
    expect(call.data.reviewerFeedback).toBe('We spoke by phone.')
  })

  // Both halves of "still as I found it" in the where: the state it was in, and
  // the reviewer who held it. A completion that raced a cancellation, or one
  // that raced a handover, matches nothing rather than overwriting it.
  it('pins the status and the holder in the where of the update', async () => {
    signedInAs(HOLDER)
    findUnique().mockResolvedValue(claimed())

    await complete(request({ reviewerFeedback: 'Answered.' }), params())

    expect(updateMany().mock.calls[0][0].where).toMatchObject({
      id: REVIEW_ID,
      status: 'CLAIMED',
      reviewerId: HOLDER,
    })
  })

  // PENDING -> COMPLETED is the transition the table exists to forbid: a case
  // that goes straight from asked to answered was never opened by anybody.
  it('refuses to complete a case nobody claimed', async () => {
    signedInAs(HOLDER)
    findUnique().mockResolvedValue(row())

    const res = await complete(request({ reviewerFeedback: 'Answered.' }), params())

    expect(res.status).toBe(409)
    expect(updateMany()).not.toHaveBeenCalled()
  })

  it('refuses to complete a case that is already completed', async () => {
    signedInAs(HOLDER)
    findUnique().mockResolvedValue(
      row({ status: 'COMPLETED', reviewerId: HOLDER, claimedAt: new Date(), completedAt: new Date() })
    )

    const res = await complete(request({ reviewerFeedback: 'Answered again.' }), params())

    expect(res.status).toBe(409)
    expect(updateMany()).not.toHaveBeenCalled()
  })

  /**
   * HumanReview has one reviewer column. A staff member writing their answer
   * onto a case somebody else holds would file their clinical opinion under
   * that other person's name, and there is no second column to correct it with.
   */
  it('refuses a completion from someone other than the reviewer holding it', async () => {
    signedInAs(OTHER)
    findUnique().mockResolvedValue(claimed())

    const res = await complete(request({ reviewerFeedback: 'Answered.' }), params())

    expect(res.status).toBe(409)
    expect(updateMany()).not.toHaveBeenCalled()
  })

  it('is a 404 for a review that does not exist', async () => {
    signedInAs(HOLDER)
    findUnique().mockResolvedValue(null)

    const res = await complete(request({ reviewerFeedback: 'Answered.' }), params())

    expect(res.status).toBe(404)
    expect(updateMany()).not.toHaveBeenCalled()
  })

  it('tells a completion that matched no rows that it lost', async () => {
    signedInAs(HOLDER)
    findUnique()
      .mockResolvedValueOnce(claimed())
      .mockResolvedValueOnce(row({ status: 'CANCELLED', cancelledAt: new Date() }))
    updateMany().mockResolvedValue({ count: 0 })

    const res = await complete(request({ reviewerFeedback: 'Answered.' }), params())

    expect(res.status).toBe(409)
  })

  it('answers 500 with an error key when the write throws', async () => {
    signedInAs(HOLDER)
    findUnique().mockResolvedValue(claimed())
    updateMany().mockRejectedValue(new Error('pool exhausted'))
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {})

    const res = await complete(request({ reviewerFeedback: 'Answered.' }), params())

    expect(res.status).toBe(500)
    await expect(res.json()).resolves.toHaveProperty('error')
    logged.mockRestore()
  })

  /**
   * The log line carries the failure's shape and nothing the database chose to
   * quote. A constraint violation on `human_reviews` names the offending row,
   * and that row holds `submittedSummary` -- a member's own account of their
   * marriage. Logging the caught error writes it into a log file.
   */
  it('never writes the caught error into the log line', async () => {
    signedInAs(HOLDER)
    findUnique().mockResolvedValue(claimed())
    const clinical = 'my husband said he would leave if I told anyone'
    updateMany().mockRejectedValue(new Error(`Failing row contains (${clinical})`))
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {})

    await complete(request({ reviewerFeedback: 'Answered.' }), params())

    expect(JSON.stringify(logged.mock.calls)).not.toContain(clinical)
    logged.mockRestore()
  })
})

describe('the ReviewClaimEvent claim and complete write', () => {
  const events = () => (prisma.reviewClaimEvent.create as jest.Mock).mock.calls.map((c) => c[0].data)

  it('writes one CLAIM event with no previous holder and no reason', async () => {
    signedInAs(HOLDER)
    findUnique().mockResolvedValue(row())

    await claim(request(), params())

    expect(events()).toEqual([
      {
        reviewId: REVIEW_ID,
        subjectId: SUBJECT,
        kind: 'CLAIM',
        fromStatus: 'PENDING',
        actorKind: 'STAFF',
        staffUserId: HOLDER,
        previousHolderId: null,
        reason: null,
      },
    ])
  })

  /**
   * The answer is clinical text addressed to the member. It stays in
   * reviewerFeedback, where it can be corrected or erased with the case, and is
   * never copied into an append-only table.
   */
  it('writes one COMPLETE event that does not carry the answer', async () => {
    signedInAs(HOLDER)
    findUnique().mockResolvedValue(
      row({ status: 'CLAIMED', reviewerId: HOLDER, claimedAt: new Date('2026-09-01T00:00:00Z') })
    )

    await complete(request({ reviewerFeedback: 'We spoke by phone.' }), params())

    expect(events()).toEqual([
      expect.objectContaining({
        kind: 'COMPLETE',
        fromStatus: 'CLAIMED',
        staffUserId: HOLDER,
        previousHolderId: HOLDER,
        reason: null,
      }),
    ])
    expect(JSON.stringify(events())).not.toContain('We spoke by phone.')
  })

  it('writes nothing for a claim that lost its race', async () => {
    signedInAs(OTHER)
    findUnique().mockResolvedValueOnce(row()).mockResolvedValueOnce({ status: 'CLAIMED' })
    updateMany().mockResolvedValue({ count: 0 })

    await claim(request(), params())

    expect(events()).toHaveLength(0)
  })

  it('answers 500 when the event cannot be written', async () => {
    signedInAs(HOLDER)
    findUnique().mockResolvedValue(row())
    ;(prisma.reviewClaimEvent.create as jest.Mock).mockRejectedValue(new Error('insert refused'))
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {})

    const res = await claim(request(), params())

    expect(res.status).toBe(500)
    logged.mockRestore()
  })
})

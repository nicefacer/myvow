/**
 * The two ways a case leaves a reviewer, and the one way a member leaves the
 * queue.
 *
 * Both transitions existed in `@/lib/reviews/status` and were reachable from
 * nowhere, and the absence of each had a cost that was not tidiness:
 *
 *  - with no cancel, staff closing a superseded case could only leave it to
 *    breach its SLA or *complete* it, which files an invented `reviewerFeedback`
 *    under a named reviewer. Nothing afterwards distinguishes that row from a
 *    real clinical answer, which is exactly the misattribution the complete
 *    route's holder check exists to prevent;
 *  - with no withdraw, a member who resolved things themselves could not say so,
 *    so a reviewer spent clinical time on a closed situation and then made
 *    contact about a crisis the member considers over;
 *  - with no release, a reviewer who claimed a case and walked away blocked that
 *    member until somebody wrote an UPDATE by hand.
 *
 * What is asserted here is the same thing the claim suite asserts: that the
 * transition table is consulted before the write, that nothing is written when
 * it says no, and that the state the caller believed the row was in is carried
 * into the `where` rather than checked in an `if` above it. The guards are
 * proved against a real Postgres, and against the CHECK, in
 * review-cancel-release.integration.test.ts.
 */
jest.mock('next-auth', () => ({ getServerSession: jest.fn() }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))
/*
 * The transitions now run inside `prisma.$transaction(fn)`. The mock hands the
 * callback this same object as its transaction client, so the existing
 * assertions on findUnique/updateMany still describe the queries sent -- and
 * `reviewClaimEvent.create` is where the event each move writes is observed.
 * Whether that write really shares the UPDATE's transaction is not something a
 * mock can show; review-claim-events.integration.test.ts proves it against
 * Postgres.
 */
jest.mock('@/lib/prisma', () => {
  const prisma: Record<string, unknown> = {
    humanReview: { findUnique: jest.fn(), updateMany: jest.fn() },
    reviewClaimEvent: { create: jest.fn() },
    user: { findUnique: jest.fn() },
  }
  prisma.$transaction = jest.fn(async (fn: (tx: unknown) => unknown) => fn(prisma))
  return { prisma }
})
jest.mock('@/lib/audit', () => ({ logAudit: jest.fn(async () => undefined) }))

import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { logAudit } from '@/lib/audit'
import { POST as cancel } from '@/app/api/admin/reviews/[reviewId]/cancel/route'
import { POST as release } from '@/app/api/admin/reviews/[reviewId]/release/route'
import { POST as withdraw } from '@/app/api/chatrestore/request-review/[reviewId]/withdraw/route'

const REVIEW_ID = 'rev-1'
const HOLDER = 'staff-holder'
const MEMBER = 'member-1'
const MEMBER_EMAIL = 'member@test.invalid'
const SUBJECT = '0f0f0f0f-1111-2222-3333-444444444444'
const RELEASE_REASON = 'Reviewer on sick leave; case is urgent.'

/** Tab, no-break space, ideographic space: whitespace to JS trim, built at runtime. */
const PAD = [9, 160, 12288].map((code) => String.fromCharCode(code)).join('').repeat(4)

const findUnique = () => prisma.humanReview.findUnique as jest.Mock
const updateMany = () => prisma.humanReview.updateMany as jest.Mock
const audited = () => logAudit as jest.Mock

function params() {
  return { params: Promise.resolve({ reviewId: REVIEW_ID }) }
}

function request(body?: unknown): Request {
  return new Request(`http://localhost/api/admin/reviews/${REVIEW_ID}/cancel`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

function signedInAs(id: string, role: string) {
  ;(getServerSession as jest.Mock).mockResolvedValue({ user: { id, role } })
}

function signedInAsMember() {
  ;(getServerSession as jest.Mock).mockResolvedValue({
    user: { id: MEMBER, email: MEMBER_EMAIL, role: 'USER' },
  })
  ;(prisma.user.findUnique as jest.Mock).mockResolvedValue({ id: MEMBER })
}

/**
 * The row as `cancelReview`'s own `select` returns one: the state columns plus
 * the owner, read through the case profile. Spelled out in full rather than
 * partial, because a fixture that omits a nullable column hands the code
 * `undefined` where production hands it `null`, and `undefined !== MEMBER` would
 * make the ownership test pass for the wrong reason.
 */
function row(overrides: Record<string, unknown> = {}) {
  return {
    id: REVIEW_ID,
    status: 'PENDING' as const,
    reviewerId: null as string | null,
    claimedAt: null as Date | null,
    completedAt: null as Date | null,
    cancelledAt: null as Date | null,
    caseProfile: { userId: MEMBER, user: { subjectId: SUBJECT } },
    ...overrides,
  }
}

const claimed = (by = HOLDER) =>
  row({ status: 'CLAIMED', reviewerId: by, claimedAt: new Date('2026-09-01T00:00:00Z') })

beforeEach(() => {
  jest.clearAllMocks()
  updateMany().mockResolvedValue({ count: 1 })
  // Reset, not just cleared: a test that makes the insert fail must not leak
  // that failure into the next one.
  ;(prisma.reviewClaimEvent.create as jest.Mock).mockReset().mockResolvedValue({})
})

describe('POST /api/admin/reviews/[reviewId]/cancel', () => {
  it('refuses a caller who is not staff, before reading anything', async () => {
    signedInAs('member', 'USER')

    const res = await cancel(request({ reason: 'superseded' }), params())

    expect(res.status).toBe(401)
    expect(findUnique()).not.toHaveBeenCalled()
    expect(updateMany()).not.toHaveBeenCalled()
  })

  it('refuses a staff role that carries no user id', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue({ user: { role: 'STAFF' } })

    const res = await cancel(request({ reason: 'superseded' }), params())

    expect(res.status).toBe(401)
    expect(updateMany()).not.toHaveBeenCalled()
  })

  // A cancellation is a decision about somebody else's clinical case, and the
  // record of it has to say why. An empty reason is a cancellation nobody can
  // account for afterwards, which is the state this endpoint exists to replace.
  it('refuses a missing or empty reason without writing', async () => {
    signedInAs(HOLDER, 'STAFF')
    findUnique().mockResolvedValue(row())

    expect((await cancel(request({}), params())).status).toBe(400)
    expect((await cancel(request({ reason: '   ' }), params())).status).toBe(400)
    expect((await cancel(request(), params())).status).toBe(400)
    // Below the ten-character floor, and padding that only looks long enough.
    expect((await cancel(request({ reason: 'too short' }), params())).status).toBe(400)
    expect((await cancel(request({ reason: `${PAD}short${PAD}` }), params())).status).toBe(400)

    expect(updateMany()).not.toHaveBeenCalled()
    expect(prisma.reviewClaimEvent.create).not.toHaveBeenCalled()
  })

  it('pins the expected status in the where of the update', async () => {
    signedInAs(HOLDER, 'STAFF')
    findUnique().mockResolvedValue(row())

    const res = await cancel(request({ reason: 'Member called; already resolved.' }), params())

    expect(res.status).toBe(200)
    const call = updateMany().mock.calls[0][0]
    expect(call.where).toMatchObject({ id: REVIEW_ID, status: 'PENDING' })
    expect(call.data.status).toBe('CANCELLED')
    expect(call.data.cancelledAt).toBeInstanceOf(Date)
  })

  /**
   * The CHECK permits a cancelled row to keep both columns, and that permission
   * is the whole reason cancelling is safe: a case a reviewer had opened stays
   * attributed to them. Clearing either would make this a release wearing a
   * cancel's name and would destroy the evidence a release at least records.
   */
  it('leaves the reviewer and the claim time on a case somebody had opened', async () => {
    signedInAs('staff-supervisor', 'ADMIN')
    findUnique().mockResolvedValue(claimed())

    const res = await cancel(request({ reason: 'Duplicate of a later request.' }), params())

    expect(res.status).toBe(200)
    const call = updateMany().mock.calls[0][0]
    expect(call.where).toMatchObject({ id: REVIEW_ID, status: 'CLAIMED' })
    expect(call.data).not.toHaveProperty('reviewerId')
    expect(call.data).not.toHaveProperty('claimedAt')
    expect(call.data).not.toHaveProperty('completedAt')
  })

  /**
   * The reason must not land in `reviewerFeedback`. That column is what the
   * member is told a reviewer concluded, and "superseded by a later request"
   * sitting in it recreates the "was this answered?" ambiguity that cancelling
   * exists to remove.
   */
  it('never writes the reason into the reviewer feedback column', async () => {
    signedInAs(HOLDER, 'STAFF')
    findUnique().mockResolvedValue(row())

    await cancel(request({ reason: 'Superseded by a later request.' }), params())

    const call = updateMany().mock.calls[0][0]
    expect(call.data).not.toHaveProperty('reviewerFeedback')
    expect(JSON.stringify(call.data)).not.toContain('Superseded')
  })

  it('records the cancellation, its reason and who did it', async () => {
    signedInAs(HOLDER, 'STAFF')
    findUnique().mockResolvedValue(row())

    await cancel(request({ reason: 'Member reconciled.' }), params())

    expect(audited()).toHaveBeenCalledTimes(1)
    const entry = audited().mock.calls[0][0]
    expect(entry).toMatchObject({ userId: HOLDER, entity: 'HumanReview', entityId: REVIEW_ID })
    expect(entry.changes.cancelReason.new).toBe('Member reconciled.')
    expect(entry.changes.cancelledBy.new).toBe('STAFF')
  })

  it('does not record a cancellation that did not happen', async () => {
    signedInAs(HOLDER, 'STAFF')
    findUnique().mockResolvedValue(
      row({ status: 'COMPLETED', reviewerId: HOLDER, claimedAt: new Date(), completedAt: new Date() })
    )

    const res = await cancel(request({ reason: 'Too late to withdraw it.' }), params())

    expect(res.status).toBe(409)
    expect(updateMany()).not.toHaveBeenCalled()
    expect(audited()).not.toHaveBeenCalled()
  })

  // COMPLETED and CANCELLED are terminal in the transition table. Un-answering a
  // member by cancelling an answered case is the failure that table exists to
  // stop, and the CHECK cannot see it: an update that also nulled `completedAt`
  // would be a perfectly legal row.
  it.each(['COMPLETED', 'CANCELLED'])('refuses to cancel a %s case', async (status) => {
    signedInAs(HOLDER, 'STAFF')
    findUnique().mockResolvedValue(
      row({
        status,
        reviewerId: HOLDER,
        claimedAt: new Date(),
        completedAt: status === 'COMPLETED' ? new Date() : null,
        cancelledAt: status === 'CANCELLED' ? new Date() : null,
      })
    )

    const res = await cancel(request({ reason: 'Closing it.' }), params())

    expect(res.status).toBe(409)
    expect(updateMany()).not.toHaveBeenCalled()
  })

  it('is a 404 for a review that does not exist', async () => {
    signedInAs(HOLDER, 'STAFF')
    findUnique().mockResolvedValue(null)

    const res = await cancel(request({ reason: 'Gone from the queue.' }), params())

    expect(res.status).toBe(404)
    expect(updateMany()).not.toHaveBeenCalled()
  })

  it('tells a cancellation that matched no rows that it lost', async () => {
    signedInAs(HOLDER, 'STAFF')
    findUnique()
      .mockResolvedValueOnce(row())
      .mockResolvedValueOnce({ status: 'CLAIMED' })
    updateMany().mockResolvedValue({ count: 0 })

    const res = await cancel(request({ reason: 'Closing it.' }), params())

    expect(res.status).toBe(409)
    await expect(res.json()).resolves.toMatchObject({ status: 'CLAIMED' })
    expect(audited()).not.toHaveBeenCalled()
  })

  it('answers 500 with an error key when the database throws', async () => {
    signedInAs(HOLDER, 'STAFF')
    findUnique().mockRejectedValue(new Error('pool exhausted'))
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {})

    const res = await cancel(request({ reason: 'Closing it.' }), params())

    expect(res.status).toBe(500)
    await expect(res.json()).resolves.toHaveProperty('error')
    logged.mockRestore()
  })
})

describe('POST /api/chatrestore/request-review/[reviewId]/withdraw', () => {
  it('refuses a caller with no session', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue(null)

    const res = await withdraw(request(), params())

    expect(res.status).toBe(401)
    expect(findUnique()).not.toHaveBeenCalled()
  })

  it('withdraws a pending request the member owns', async () => {
    signedInAsMember()
    findUnique().mockResolvedValue(row())

    const res = await withdraw(request(), params())

    expect(res.status).toBe(200)
    const call = updateMany().mock.calls[0][0]
    expect(call.where).toMatchObject({ id: REVIEW_ID, status: 'PENDING' })
    expect(call.data.status).toBe('CANCELLED')
  })

  /**
   * A member owes nobody an explanation for withdrawing, so the note is
   * optional and a body-less POST is the ordinary case -- it is what the button
   * sends.
   */
  it('accepts a withdrawal with no body at all', async () => {
    signedInAsMember()
    findUnique().mockResolvedValue(row())

    const res = await withdraw(request(), params())

    expect(res.status).toBe(200)
    expect(audited().mock.calls[0][0].changes).not.toHaveProperty('cancelReason')
  })

  /**
   * Answered 404, not 403. A refusal that distinguished "not yours" from "no
   * such case" would tell any signed-in member whether a review id they guessed
   * names a real case, which is an oracle for who is in marriage counselling.
   */
  it('is a 404, not a 403, for a case belonging to somebody else', async () => {
    signedInAsMember()
    findUnique().mockResolvedValue(row({ caseProfile: { userId: 'a-different-member' } }))

    const res = await withdraw(request(), params())

    expect(res.status).toBe(404)
    expect(updateMany()).not.toHaveBeenCalled()
    expect(audited()).not.toHaveBeenCalled()
  })

  /**
   * The member may not pull a case out from under a reviewer who is mid-call.
   * The reviewer is holding a clinical situation and would find it gone, and the
   * member would get no handover from the one person who had read their case.
   * Staff may cancel a claimed case precisely because they can speak to the
   * holder first.
   */
  it('refuses to withdraw a case a reviewer has already claimed', async () => {
    signedInAsMember()
    findUnique().mockResolvedValue(claimed())

    const res = await withdraw(request(), params())

    expect(res.status).toBe(409)
    expect(updateMany()).not.toHaveBeenCalled()
    expect(audited()).not.toHaveBeenCalled()
  })

  /**
   * The staff response shape carries `reviewerId`, which is a member of staff's
   * user id. This is the one transition caller who is not staff, so the response
   * is built by hand rather than borrowed.
   */
  it('never hands a member a staff user id', async () => {
    signedInAsMember()
    findUnique().mockResolvedValue(row())

    const body = await (await withdraw(request(), params())).json()

    expect(body).toEqual({
      id: REVIEW_ID,
      status: 'CANCELLED',
      cancelledAt: expect.any(String),
    })
  })

  it('refuses an over-long note without writing', async () => {
    signedInAsMember()
    findUnique().mockResolvedValue(row())

    const res = await withdraw(request({ reason: 'x'.repeat(1001) }), params())

    expect(res.status).toBe(400)
    expect(updateMany()).not.toHaveBeenCalled()
  })
})

describe('POST /api/admin/reviews/[reviewId]/release', () => {
  /**
   * Releasing nulls the only two columns recording that a named reviewer had a
   * member's clinical case open, so it is not offered to the holder as
   * self-service. A supervisor performing it is what keeps the act attributable
   * to somebody at the moment it happens.
   */
  it('refuses a STAFF reviewer, including the holder, before reading anything', async () => {
    signedInAs(HOLDER, 'STAFF')

    const res = await release(request({ reason: RELEASE_REASON }), params())

    expect(res.status).toBe(401)
    expect(findUnique()).not.toHaveBeenCalled()
    expect(updateMany()).not.toHaveBeenCalled()
  })

  /**
   * The route took no body until now. Releasing erases evidence from the row,
   * so the supervisor has to say why -- and the floor is measured on the
   * trimmed string, as the event table's CHECK measures it.
   */
  it('refuses a release with no reason, a short one, or padding, without writing', async () => {
    signedInAs('supervisor-1', 'ADMIN')
    findUnique().mockResolvedValue(claimed())

    expect((await release(request(), params())).status).toBe(400)
    expect((await release(request({}), params())).status).toBe(400)
    expect((await release(request({ reason: 'sick' }), params())).status).toBe(400)
    expect((await release(request({ reason: PAD }), params())).status).toBe(400)
    expect((await release(request({ reason: 'x'.repeat(1001) }), params())).status).toBe(400)

    expect(updateMany()).not.toHaveBeenCalled()
    expect(prisma.reviewClaimEvent.create).not.toHaveBeenCalled()
    expect(audited()).not.toHaveBeenCalled()
  })

  it.each(['ADMIN', 'SUPER_ADMIN'])('lets a %s release a claim', async (role) => {
    signedInAs('supervisor-1', role)
    findUnique().mockResolvedValue(claimed())

    const res = await release(request({ reason: RELEASE_REASON }), params())

    expect(res.status).toBe(200)
  })

  /**
   * Both halves of "still as I found it" in the `where`. A release that raced a
   * handover would otherwise unseat whoever holds the case now rather than the
   * reviewer the supervisor actually decided about.
   */
  it('pins the status and the holder in the where of the update', async () => {
    signedInAs('supervisor-1', 'ADMIN')
    findUnique().mockResolvedValue(claimed())

    await release(request({ reason: RELEASE_REASON }), params())

    const call = updateMany().mock.calls[0][0]
    expect(call.where).toMatchObject({ id: REVIEW_ID, status: 'CLAIMED', reviewerId: HOLDER })
    expect(call.data).toEqual({ status: 'PENDING', reviewerId: null, claimedAt: null })
  })

  /**
   * The audit row is the only surviving record of the claim, because the UPDATE
   * above nulls both columns that held it. It has to name the reviewer who was
   * released and the supervisor who did it, or the release is unaccountable.
   */
  it('records the released holder and the supervisor who released them', async () => {
    signedInAs('supervisor-1', 'ADMIN')
    findUnique().mockResolvedValue(claimed())

    await release(request({ reason: RELEASE_REASON }), params())

    const entry = audited().mock.calls[0][0]
    expect(entry).toMatchObject({ userId: 'supervisor-1', entity: 'HumanReview', entityId: REVIEW_ID })
    expect(entry.changes.reviewerId).toEqual({ old: HOLDER, new: null })
  })

  // PENDING, COMPLETED and CANCELLED all refuse. The last two matter most: a
  // release of a finished case would put an answered row back into the live
  // queue with its answer still on it.
  it.each([
    ['PENDING', row()],
    ['COMPLETED', row({ status: 'COMPLETED', reviewerId: HOLDER, claimedAt: new Date(), completedAt: new Date() })],
    ['CANCELLED', row({ status: 'CANCELLED', cancelledAt: new Date() })],
  ])('refuses to release a %s case', async (_label, current) => {
    signedInAs('supervisor-1', 'ADMIN')
    findUnique().mockResolvedValue(current)

    const res = await release(request({ reason: RELEASE_REASON }), params())

    expect(res.status).toBe(409)
    expect(updateMany()).not.toHaveBeenCalled()
    expect(audited()).not.toHaveBeenCalled()
  })

  it('is a 404 for a review that does not exist', async () => {
    signedInAs('supervisor-1', 'ADMIN')
    findUnique().mockResolvedValue(null)

    const res = await release(request({ reason: RELEASE_REASON }), params())

    expect(res.status).toBe(404)
  })

  it('tells a release that matched no rows that it lost', async () => {
    signedInAs('supervisor-1', 'ADMIN')
    findUnique()
      .mockResolvedValueOnce(claimed())
      .mockResolvedValueOnce({ status: 'COMPLETED' })
    updateMany().mockResolvedValue({ count: 0 })

    const res = await release(request({ reason: RELEASE_REASON }), params())

    expect(res.status).toBe(409)
    await expect(res.json()).resolves.toMatchObject({ status: 'COMPLETED' })
    expect(audited()).not.toHaveBeenCalled()
  })

  it('answers 500 with an error key when the write throws', async () => {
    signedInAs('supervisor-1', 'ADMIN')
    findUnique().mockResolvedValue(claimed())
    updateMany().mockRejectedValue(new Error('pool exhausted'))
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {})

    const res = await release(request({ reason: RELEASE_REASON }), params())

    expect(res.status).toBe(500)
    await expect(res.json()).resolves.toHaveProperty('error')
    logged.mockRestore()
  })
})

/**
 * The durable record each move writes, as the mocked transaction client sees
 * it. Exactly one event per landed move, none for a refused or lost one, and
 * the reason on the event rather than on the case.
 */
describe('the ReviewClaimEvent each route writes', () => {
  const events = () => (prisma.reviewClaimEvent.create as jest.Mock).mock.calls.map((c) => c[0].data)

  it('writes one CANCEL event naming the staff actor and the reason', async () => {
    signedInAs(HOLDER, 'STAFF')
    findUnique().mockResolvedValue(row())

    await cancel(request({ reason: '  Member reconciled on their own.  ' }), params())

    expect(events()).toEqual([
      {
        reviewId: REVIEW_ID,
        subjectId: SUBJECT,
        kind: 'CANCEL',
        fromStatus: 'PENDING',
        actorKind: 'STAFF',
        staffUserId: HOLDER,
        previousHolderId: null,
        reason: 'Member reconciled on their own.',
      },
    ])
  })

  it('records the holder of a claimed case that staff cancel', async () => {
    signedInAs('staff-supervisor', 'ADMIN')
    findUnique().mockResolvedValue(claimed())

    await cancel(request({ reason: 'Duplicate of a later request.' }), params())

    expect(events()).toHaveLength(1)
    expect(events()[0]).toMatchObject({
      fromStatus: 'CLAIMED',
      staffUserId: 'staff-supervisor',
      previousHolderId: HOLDER,
    })
  })

  /**
   * Neither the member's user id nor their own words reach the event. The
   * table cannot be erased, so a member's note would outlive their account
   * deletion; it stays in the general audit log, as it always did.
   */
  it('writes a MEMBER event with no user id and none of the member note', async () => {
    signedInAsMember()
    findUnique().mockResolvedValue(row())

    await withdraw(request({ reason: 'We talked it through.' }), params())

    expect(events()).toEqual([
      expect.objectContaining({
        kind: 'CANCEL',
        actorKind: 'MEMBER',
        staffUserId: null,
        subjectId: SUBJECT,
        reason: null,
      }),
    ])
    expect(JSON.stringify(events())).not.toContain(MEMBER)
    expect(JSON.stringify(events())).not.toContain('We talked it through.')
    expect(audited().mock.calls[0][0].changes.cancelReason.new).toBe('We talked it through.')
  })

  it('stores a bare withdrawal with no reason', async () => {
    signedInAsMember()
    findUnique().mockResolvedValue(row())

    await withdraw(request(), params())

    expect(events()[0].reason).toBeNull()
  })

  it('writes one RELEASE event carrying the holder the release erased', async () => {
    signedInAs('supervisor-1', 'ADMIN')
    findUnique().mockResolvedValue(claimed())

    await release(request({ reason: RELEASE_REASON }), params())

    expect(events()).toEqual([
      {
        reviewId: REVIEW_ID,
        subjectId: SUBJECT,
        kind: 'RELEASE',
        fromStatus: 'CLAIMED',
        actorKind: 'STAFF',
        staffUserId: 'supervisor-1',
        previousHolderId: HOLDER,
        reason: RELEASE_REASON,
      },
    ])
  })

  it('writes nothing for a move that was refused or lost', async () => {
    signedInAs('supervisor-1', 'ADMIN')
    findUnique().mockResolvedValue(row())
    await release(request({ reason: RELEASE_REASON }), params())

    findUnique().mockResolvedValueOnce(claimed()).mockResolvedValueOnce({ status: 'PENDING' })
    updateMany().mockResolvedValue({ count: 0 })
    await release(request({ reason: RELEASE_REASON }), params())

    expect(events()).toHaveLength(0)
  })

  /**
   * A failed event write is a failed move. The route answers 500 and writes no
   * audit line claiming the move happened; the real rollback is proved against
   * Postgres in the integration suite.
   */
  it.each([
    ['cancel', () => cancel(request({ reason: 'Superseded by a later request.' }), params()), () => row()],
    ['release', () => release(request({ reason: RELEASE_REASON }), params()), () => claimed()],
  ])('answers 500 and logs no audit line when the %s event cannot be written', async (_label, send, current) => {
    signedInAs('supervisor-1', 'ADMIN')
    findUnique().mockResolvedValue(current())
    ;(prisma.reviewClaimEvent.create as jest.Mock).mockRejectedValue(new Error('insert refused'))
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {})

    const res = await send()

    expect(res.status).toBe(500)
    expect(audited()).not.toHaveBeenCalled()
    logged.mockRestore()
  })
})

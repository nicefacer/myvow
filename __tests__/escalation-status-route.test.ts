/**
 * The endpoint that marks a flagged case handled.
 *
 * It took whatever string a client sent and wrote it into
 * `CovenantCaseProfile.escalationStatus`. Nothing downstream reads that column
 * loosely: the provider dashboard lists the cases the safety layer flagged with
 * an exact `escalationStatus: 'PENDING'` filter, and the admin escalations list
 * keys off `not: null`. So "Resolved", "resolved", "done" and a typo were four
 * different ways to make a flagged case disappear out of the list staff work
 * from, with nobody told and nothing to distinguish it from a case that was
 * genuinely dealt with.
 *
 * The endpoint was kept rather than deleted. The claim and complete routes move
 * `HumanReview`, which is a different row on a different axis -- a profile can
 * be escalated with no review requested, and a review can be queued on a
 * profile that never escalated -- so deleting this would have left the column
 * with no writer at all and a flagged case permanently unresolvable.
 */
jest.mock('next-auth', () => ({ getServerSession: jest.fn() }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))
jest.mock('@/lib/prisma', () => ({
  prisma: { covenantCaseProfile: { update: jest.fn(), findMany: jest.fn() } },
}))
// PATCH writes covenant_case_profiles (a Phase-1 RLS table, Slice 7) through
// withRls() rather than the plain `prisma` mocked above; route it at that
// same mock rather than opening a real (unmockable) database connection.
// GET's listEscalations() stays on the elevated client (src/lib/db-elevated.ts,
// which just re-exports `prisma`), so it is already covered by the mock above.
jest.mock('@/lib/rls', () => ({
  withRls: (_userId: unknown, _role: unknown, fn: (tx: unknown) => unknown) =>
    fn(jest.requireMock('@/lib/prisma').prisma),
}))

import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { GET, PATCH } from '@/app/api/admin/escalations/route'

const CASE_ID = 'case-1'

const update = () => prisma.covenantCaseProfile.update as jest.Mock
const findMany = () => prisma.covenantCaseProfile.findMany as jest.Mock

function patch(body: unknown): Request {
  return new Request('http://localhost/api/admin/escalations', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

beforeEach(() => {
  jest.clearAllMocks()
  ;(getServerSession as jest.Mock).mockResolvedValue({ user: { id: 'staff-1', role: 'STAFF' } })
  update().mockResolvedValue({ id: CASE_ID, escalationStatus: 'RESOLVED' })
})

describe('PATCH /api/admin/escalations', () => {
  it('refuses a caller who is not staff', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue({ user: { id: 'member', role: 'USER' } })

    const res = await PATCH(patch({ caseProfileId: CASE_ID, status: 'RESOLVED' }))

    expect(res.status).toBe(401)
    expect(update()).not.toHaveBeenCalled()
  })

  it('writes a known status', async () => {
    const res = await PATCH(patch({ caseProfileId: CASE_ID, status: 'RESOLVED' }))

    expect(res.status).toBe(200)
    const call = update().mock.calls[0][0]
    expect(call.where).toEqual({ id: CASE_ID })
    expect(call.data).toEqual({ escalationStatus: 'RESOLVED' })
  })

  /**
   * Null is refused, and it is the most destructive body this endpoint could
   * ever have accepted.
   *
   * An earlier draft allowed it, on the reasoning that clearing a flag is a real
   * action and should stay expressible. Three things are wrong with that. It was
   * never expressible before, so nothing was being preserved; nothing in the
   * application asks for it; and it is strictly worse than the misspelling this
   * endpoint was hardened against. A bad spelling leaves the column non-null, so
   * listEscalations -- which keys off `not: null` -- still carries the case. Null
   * takes it out of that list, out of the provider dashboard's exact 'PENDING'
   * filter and out of the mission-critical metrics simultaneously, with no audit
   * row, and nothing in the application ever writes 'PENDING' back. A case the
   * safety layer flagged URGENT would be gone for good and nobody would be told.
   */
  it('refuses an explicit null and writes nothing', async () => {
    const res = await PATCH(patch({ caseProfileId: CASE_ID, status: null }))

    expect(res.status).toBe(400)
    expect(update()).not.toHaveBeenCalled()
  })

  // The bug, in the spellings that actually turn up in a queue people work by
  // hand. Every one of these makes the case vanish from the dashboard's
  // `escalationStatus: 'PENDING'` filter while claiming to be a valid state.
  it.each(['resolved', 'Resolved', 'RESOLVE', 'done', 'PENDING ', '', 42, undefined])(
    'refuses %p without writing',
    async (status) => {
      const res = await PATCH(patch({ caseProfileId: CASE_ID, status }))

      expect(res.status).toBe(400)
      expect(update()).not.toHaveBeenCalled()
    }
  )

  it('refuses a body with no case profile', async () => {
    const res = await PATCH(patch({ status: 'RESOLVED' }))

    expect(res.status).toBe(400)
    expect(update()).not.toHaveBeenCalled()
  })

  // The queue module's rule, applied to the one escalation endpoint that
  // writes: map the fields by hand, never hand back a Prisma row. The row this
  // touches carries riskLevel, crisisClassification, assessmentData and the
  // member's userId, and returning it spread a clinical record into the
  // response to a request that only set one flag.
  it('answers with the flag it set and nothing else off the case', async () => {
    update().mockResolvedValue({
      id: CASE_ID,
      escalationStatus: 'RESOLVED',
      userId: 'member-1',
      riskLevel: 'urgent',
      crisisClassification: 'domestic violence',
    })

    const res = await PATCH(patch({ caseProfileId: CASE_ID, status: 'RESOLVED' }))

    await expect(res.json()).resolves.toEqual({ id: CASE_ID, escalationStatus: 'RESOLVED' })
  })

  // Prisma raises P2025 for an update that matched nothing. Reported as a 500,
  // a staff member retrying a stale case id would be told the server is broken.
  it('is a 404 for a case profile that does not exist', async () => {
    update().mockRejectedValue(Object.assign(new Error('not found'), { code: 'P2025' }))

    const res = await PATCH(patch({ caseProfileId: 'gone', status: 'RESOLVED' }))

    expect(res.status).toBe(404)
  })
})

/**
 * The read half, which had no test at all despite its signature changing when
 * the User join came out of it.
 *
 * What is asserted is the thing that change was for: this list is worked under
 * pseudonyms, so no row it hands back may carry a name, an email or a userId.
 * The query is checked as well as the answer, because a `select` that asked for
 * the member and a mapper that dropped them would pass an assertion about the
 * response while still pulling identity across the process boundary.
 */
describe('GET /api/admin/escalations', () => {
  const dbRow = {
    id: CASE_ID,
    subjectId: 'subject-token-1',
    escalationStatus: 'PENDING',
    escalationReason: 'Safety classifier flagged self-harm language.',
    riskLevel: 'urgent',
    crisisClassification: 'self harm',
    updatedAt: new Date('2026-09-14T10:00:00Z'),
  }

  beforeEach(() => {
    findMany().mockResolvedValue([dbRow])
  })

  it('refuses a caller who is not staff, before reading anything', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue({ user: { id: 'member', role: 'USER' } })

    const res = await GET()

    expect(res.status).toBe(401)
    expect(findMany()).not.toHaveBeenCalled()
  })

  it('refuses a caller with no session at all', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue(null)

    const res = await GET()

    expect(res.status).toBe(401)
    expect(findMany()).not.toHaveBeenCalled()
  })

  it('never asks the database for the member behind a case', async () => {
    await GET()

    const call = findMany().mock.calls[0][0]
    expect(call).not.toHaveProperty('include')
    expect(call.select).not.toHaveProperty('user')
    expect(call.select).not.toHaveProperty('userId')
  })

  it('names each case by its subject token and carries no identity', async () => {
    const res = await GET()

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toHaveLength(1)
    expect(body[0]).toEqual({
      id: CASE_ID,
      subjectRef: 'subject-token-1',
      subjectRefKind: 'SUBJECT',
      escalationStatus: 'PENDING',
      escalationReason: 'Safety classifier flagged self-harm language.',
      riskLevel: 'urgent',
      crisisClassification: 'self harm',
      updatedAt: dbRow.updatedAt.toISOString(),
    })
  })

  // A profile written before the pseudonym was mirrored has no subjectId, and
  // the row's own id stands in. Labelled ROW so a reviewer cannot read two
  // fallback refs as two different members -- and never the userId, which is the
  // obvious thing to reach for and the one value that would undo all of this.
  it('falls back to the row id, marked as a row ref, when there is no subject', async () => {
    findMany().mockResolvedValue([{ ...dbRow, subjectId: null }])

    const body = await (await GET()).json()

    expect(body[0].subjectRef).toBe(CASE_ID)
    expect(body[0].subjectRefKind).toBe('ROW')
  })

  it('is a 500 with an error key rather than a crash when the read fails', async () => {
    findMany().mockRejectedValue(new Error('pool exhausted'))

    const res = await GET()

    expect(res.status).toBe(500)
    await expect(res.json()).resolves.toHaveProperty('error')
  })
})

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
  prisma: { covenantCaseProfile: { update: jest.fn() } },
}))

import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { PATCH } from '@/app/api/admin/escalations/route'

const CASE_ID = 'case-1'

const update = () => prisma.covenantCaseProfile.update as jest.Mock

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

  // Clearing the flag entirely is a real action -- the column is nullable and a
  // null profile is one the escalations list does not carry at all -- so it has
  // to be expressible without being able to send anything else.
  it('accepts an explicit null to clear the flag', async () => {
    update().mockResolvedValue({ id: CASE_ID, escalationStatus: null })

    const res = await PATCH(patch({ caseProfileId: CASE_ID, status: null }))

    expect(res.status).toBe(200)
    expect(update().mock.calls[0][0].data).toEqual({ escalationStatus: null })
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

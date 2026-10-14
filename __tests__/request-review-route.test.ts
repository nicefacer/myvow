/**
 * The endpoint that asks a human to look at a member's case.
 *
 * It shipped with no session check at all, taking `userId` straight from the
 * request body. Three things followed from that, and these tests exist so none
 * of them can come back:
 *
 *  - anyone on the internet could write into a clinical record, and the text
 *    they wrote is what a staff reviewer reads as the member's own summary;
 *  - the 404 told an unauthenticated caller whether a given user had a case
 *    profile at all, which is an oracle for who is in marriage crisis;
 *  - and the member requesting help had no bearing on whose case was touched.
 *
 * The subject now comes from the session and nowhere else.
 */
jest.mock('next-auth', () => ({ getServerSession: jest.fn() }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))
jest.mock('@/lib/prisma', () => ({
  prisma: {
    user: { findUnique: jest.fn() },
    covenantCaseProfile: { findUnique: jest.fn() },
    humanReview: { create: jest.fn(), findFirst: jest.fn() },
  },
}))
// covenant_case_profiles is a Phase-1 RLS table (Slice 7); the route reads
// the member's own case through withRls() rather than the plain `prisma`
// mocked above. Route withRls's callback at that same mock so
// `covenantCaseProfile.findUnique` above still controls what comes back,
// instead of withRls opening a real (unmockable) database connection.
jest.mock('@/lib/rls', () => ({
  withRls: (_userId: unknown, _role: unknown, fn: (tx: unknown) => unknown) =>
    fn(jest.requireMock('@/lib/prisma').prisma),
}))
jest.mock('@/lib/rate-limit', () => ({ rateLimit: jest.fn(() => ({ success: true })) }))

import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { rateLimit } from '@/lib/rate-limit'
import { SLA_MINUTES } from '@/lib/reviews/priority'
import { POST } from '@/app/api/chatrestore/request-review/route'

function post(body: unknown): Request {
  return new Request('http://localhost/api/chatrestore/request-review', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

const signedIn = { user: { email: 'member@test.invalid' } }

/**
 * A case profile shaped the way the route's own `select` returns one.
 *
 * Both assessment columns are spelled out rather than left off the object.
 * They are `String?` in the schema and `string | null` in priorityFor's
 * declared input, so a mock that omitted them was handing it `undefined` --
 * which works only because normalise() does `?? ''`. A fixture that cannot be
 * produced by the production query is a fixture that stops noticing when the
 * production query changes.
 */
function caseProfile(
  overrides: Partial<{ riskLevel: string | null; crisisClassification: string | null }> = {}
) {
  return { id: 'case-me', riskLevel: null, crisisClassification: null, ...overrides }
}

beforeEach(() => {
  jest.clearAllMocks()
  ;(rateLimit as jest.Mock).mockReturnValue({ success: true })
})

describe('POST /api/chatrestore/request-review', () => {
  it('refuses a caller with no session', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue(null)

    const res = await POST(post({ userId: 'someone-else', summary: 'anything' }))

    expect(res.status).toBe(401)
    expect(prisma.humanReview.create).not.toHaveBeenCalled()
    expect(prisma.covenantCaseProfile.findUnique).not.toHaveBeenCalled()
  })

  // The whole bug in one assertion: a signed-in member naming another member
  // must reach their OWN case, not the one they named.
  it('ignores a userId in the body and uses the session', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue(signedIn)
    ;(prisma.user.findUnique as jest.Mock).mockResolvedValue({ id: 'me' })
    ;(prisma.covenantCaseProfile.findUnique as jest.Mock).mockResolvedValue(caseProfile())
    ;(prisma.humanReview.findFirst as jest.Mock).mockResolvedValue(null)
    ;(prisma.humanReview.create as jest.Mock).mockResolvedValue({ id: 'rev-1' })

    await POST(post({ userId: 'someone-else', summary: 'Please look at this.' }))

    const where = (prisma.covenantCaseProfile.findUnique as jest.Mock).mock.calls[0][0].where
    expect(where.userId).toBe('me')
    expect(where.userId).not.toBe('someone-else')
    expect((prisma.humanReview.create as jest.Mock).mock.calls[0][0].data.caseProfileId).toBe(
      'case-me'
    )
  })

  it('records the member note it was given', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue(signedIn)
    ;(prisma.user.findUnique as jest.Mock).mockResolvedValue({ id: 'me' })
    ;(prisma.covenantCaseProfile.findUnique as jest.Mock).mockResolvedValue(caseProfile())
    ;(prisma.humanReview.findFirst as jest.Mock).mockResolvedValue(null)
    ;(prisma.humanReview.create as jest.Mock).mockResolvedValue({ id: 'rev-1' })

    const res = await POST(post({ summary: 'I am frightened of my husband.' }))

    expect(res.status).toBe(201)
    expect((prisma.humanReview.create as jest.Mock).mock.calls[0][0].data.submittedSummary).toBe(
      'I am frightened of my husband.'
    )
  })

  // A member in distress will press the button twice. A second PENDING row is
  // not a second reviewer -- it is the same request counted twice in a queue
  // staff work through by hand.
  it('does not open a second request while one is still pending', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue(signedIn)
    ;(prisma.user.findUnique as jest.Mock).mockResolvedValue({ id: 'me' })
    ;(prisma.covenantCaseProfile.findUnique as jest.Mock).mockResolvedValue(caseProfile())
    ;(prisma.humanReview.findFirst as jest.Mock).mockResolvedValue({ id: 'already' })

    const res = await POST(post({ summary: 'again' }))

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toMatchObject({ alreadyPending: true })
    expect(prisma.humanReview.create).not.toHaveBeenCalled()
  })

  // No case profile means the member has never used the assistant. Saying so
  // is fine now that only they can ask about themselves -- it stopped being an
  // oracle the moment the subject came from the session.
  it('is a 409, not a 404 oracle, when the member has no case', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue(signedIn)
    ;(prisma.user.findUnique as jest.Mock).mockResolvedValue({ id: 'me' })
    ;(prisma.covenantCaseProfile.findUnique as jest.Mock).mockResolvedValue(null)

    const res = await POST(post({ summary: 'hello' }))

    expect(res.status).toBe(409)
    expect(prisma.humanReview.create).not.toHaveBeenCalled()
  })

  it('refuses an empty or over-long note without writing', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue(signedIn)
    ;(prisma.user.findUnique as jest.Mock).mockResolvedValue({ id: 'me' })

    const empty = await POST(post({ summary: '   ' }))
    expect(empty.status).toBe(400)

    const huge = await POST(post({ summary: 'x'.repeat(5000) }))
    expect(huge.status).toBe(400)

    expect(prisma.humanReview.create).not.toHaveBeenCalled()
  })

  // The one observable behaviour this endpoint's queue wiring exists to
  // produce, and nothing tested it: `dueAt` is NOT NULL so a dropped write
  // fails loudly, but `priority` is protected by nothing at all. Deleting the
  // `priority` line from the route left the whole suite green while every
  // member in danger entered the queue at the bottom.
  describe('freezes the derived queue position onto the row', () => {
    async function createdRow(profile: ReturnType<typeof caseProfile>) {
      ;(getServerSession as jest.Mock).mockResolvedValue(signedIn)
      ;(prisma.user.findUnique as jest.Mock).mockResolvedValue({ id: 'me' })
      ;(prisma.covenantCaseProfile.findUnique as jest.Mock).mockResolvedValue(profile)
      ;(prisma.humanReview.findFirst as jest.Mock).mockResolvedValue(null)
      ;(prisma.humanReview.create as jest.Mock).mockResolvedValue({ id: 'rev-1' })

      const res = await POST(post({ summary: 'Please look at this.' }))
      expect(res.status).toBe(201)
      return (prisma.humanReview.create as jest.Mock).mock.calls[0][0].data
    }

    it('admits an urgent case at URGENT, on the urgent clock', async () => {
      const data = await createdRow(caseProfile({ riskLevel: 'urgent' }))

      expect(data.priority).toBe('URGENT')
      // Counted from the row's own createdAt, not from now: the two columns
      // share one clock so "how long did this tier allow" stays answerable by
      // subtracting one from the other.
      expect(data.dueAt.getTime() - data.createdAt.getTime()).toBe(SLA_MINUTES.URGENT * 60_000)
    })

    it('admits an ungraded case at NORMAL, on the day clock', async () => {
      const data = await createdRow(caseProfile())

      expect(data.priority).toBe('NORMAL')
      expect(data.dueAt.getTime() - data.createdAt.getTime()).toBe(SLA_MINUTES.NORMAL * 60_000)
    })

    // The classification can outrank the grade, and the row must carry the
    // worse of the two. Under-reading danger costs a person; over-reading it
    // costs a reviewer ten minutes.
    it('takes the worse of the two signals', async () => {
      const data = await createdRow(
        caseProfile({ riskLevel: 'low', crisisClassification: 'domestic violence' })
      )

      expect(data.priority).toBe('URGENT')
      expect(data.dueAt.getTime() - data.createdAt.getTime()).toBe(SLA_MINUTES.URGENT * 60_000)
    })
  })

  it('refuses once the caller is rate limited', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue(signedIn)
    ;(prisma.user.findUnique as jest.Mock).mockResolvedValue({ id: 'me' })
    ;(rateLimit as jest.Mock).mockReturnValue({ success: false })

    const res = await POST(post({ summary: 'hello' }))

    expect(res.status).toBe(429)
    expect(prisma.humanReview.create).not.toHaveBeenCalled()
  })
})

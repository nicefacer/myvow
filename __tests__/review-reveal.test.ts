/**
 * Revealing the member behind a pseudonymous case.
 *
 * The queue shows a subject token and clinical context, never a name. A
 * reviewer who genuinely needs the name -- a safeguarding referral, a call to
 * somebody in danger -- asks for it here, and asking leaves a row.
 *
 * Two properties carry the whole design, and both are asserted below rather
 * than described in a comment somewhere:
 *
 *  - the log is written BEFORE the identity is read, in one transaction. An
 *    access that cannot be accounted for must not happen, so a failed log write
 *    has to mean no name comes back -- not a name returned with a warning
 *    logged, which is the shape this would take if anybody wrote it the
 *    convenient way round;
 *  - the reason is required and has a floor. A reveal recorded as "because"
 *    accounts for nothing while looking like it accounts for something, and a
 *    log that is trusted and empty is worse than no log. A request that fails
 *    that check must write no row and perform no lookup, because a rejected
 *    request is not an access.
 *
 * getIdentity is mocked throughout: what matters here is whether it was called
 * at all and in what order, never what it decrypts.
 */
jest.mock('next-auth', () => ({ getServerSession: jest.fn() }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))
jest.mock('@/lib/identity', () => ({ getIdentity: jest.fn() }))
jest.mock('@/lib/rate-limit', () => ({ rateLimit: jest.fn(() => ({ success: true })) }))
// The transaction client and the top-level client share the same delegate
// objects, so a test can assert on `prisma.caseAccessEvent.create` without
// reaching inside the mock's closure. The route is exercised against the real
// revealIdentity rather than a mocked one, which is what lets "no log row and
// no lookup" be asserted at the delegate instead of taken on trust from a
// module boundary.
jest.mock('@/lib/prisma', () => {
  const delegates = {
    humanReview: { findUnique: jest.fn() },
    caseAccessEvent: { create: jest.fn() },
  }
  // Marked, so a test can tell the transaction client apart from the singleton
  // while both still share one set of delegate mocks to assert against.
  const tx = { __transaction: true, ...delegates }
  return {
    prisma: {
      ...delegates,
      $transaction: jest.fn((run: (client: unknown) => unknown) => run(tx)),
    },
  }
})

import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { getIdentity } from '@/lib/identity'
import { rateLimit } from '@/lib/rate-limit'
import { REASON_MAX_LENGTH, REASON_MIN_LENGTH, revealIdentity } from '@/lib/reviews/reveal'
import { POST } from '@/app/api/admin/reviews/[reviewId]/identity/route'

const REVIEW_ID = 'rev-1'
const SUBJECT_ID = '11111111-2222-3333-4444-555555555555'
const STAFF_ID = 'staff-1'
const REASON = 'Safeguarding referral to the local authority.'

const findUnique = prisma.humanReview.findUnique as jest.Mock
const createEvent = prisma.caseAccessEvent.create as jest.Mock
const lookUpIdentity = getIdentity as jest.Mock

/**
 * The row the reveal selects.
 *
 * The pseudonym hangs off `user`, because that is where the authoritative one
 * lives: User.subjectId is `@unique @default(uuid())` and NOT NULL, while
 * CovenantCaseProfile.subjectId is a mirror that was nullable and is not
 * guaranteed to have been backfilled. The fixture deliberately leaves the
 * mirror empty, so any implementation that reads it writes a null pseudonym and
 * every assertion on `logged.subjectId` below goes red.
 */
function reviewRow(subjectId: string | null = SUBJECT_ID) {
  return {
    id: REVIEW_ID,
    caseProfile: {
      userId: 'member-1',
      subjectId: null,
      user: { subjectId },
    },
  }
}

function identityRow() {
  return {
    userId: 'member-1',
    subjectId: SUBJECT_ID,
    firstName: 'Ada',
    lastName: 'Okonkwo',
    email: 'ada@test.invalid',
    phone: '+15550100',
    sealed: true,
  }
}

function post(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`http://localhost/api/admin/reviews/${REVIEW_ID}/identity`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
}

function routeParams() {
  return { params: Promise.resolve({ reviewId: REVIEW_ID }) }
}

const staffSession = {
  user: { id: STAFF_ID, email: 'reviewer@test.invalid', role: 'STAFF' },
}

beforeEach(() => {
  jest.clearAllMocks()
  ;(rateLimit as jest.Mock).mockReturnValue({ success: true })
  findUnique.mockResolvedValue(reviewRow())
  createEvent.mockResolvedValue({ id: 'evt-1' })
  lookUpIdentity.mockResolvedValue(identityRow())
})

describe('revealIdentity', () => {
  it('records the access and returns the three identity fields', async () => {
    const identity = await revealIdentity({
      reviewId: REVIEW_ID,
      staffUserId: STAFF_ID,
      reason: REASON,
      ipAddress: '203.0.113.7',
      userAgent: 'Mozilla/5.0',
    })

    expect(identity).toEqual({
      firstName: 'Ada',
      lastName: 'Okonkwo',
      email: 'ada@test.invalid',
    })

    const logged = createEvent.mock.calls[0][0].data
    expect(logged).toMatchObject({
      reviewId: REVIEW_ID,
      subjectId: SUBJECT_ID,
      staffUserId: STAFF_ID,
      reason: REASON,
      ipAddress: '203.0.113.7',
      userAgent: 'Mozilla/5.0',
    })
  })

  // getIdentity also hands back subjectId, phone and a `sealed` flag. The
  // pseudonym in particular must never travel back to a client next to a name,
  // which is precisely what a spread of the identity object would do -- and
  // would keep doing silently as getIdentity grows fields.
  it('returns nothing beyond the three fields, whatever getIdentity carries', async () => {
    const identity = await revealIdentity({
      reviewId: REVIEW_ID,
      staffUserId: STAFF_ID,
      reason: REASON,
      ipAddress: null,
      userAgent: null,
    })

    expect(Object.keys(identity).sort()).toEqual(['email', 'firstName', 'lastName'])
  })

  // THE test for this task. If the log write fails, no name comes back.
  it('REGRESSION: returns no identity when the log write fails', async () => {
    createEvent.mockRejectedValue(new Error('insert failed'))

    await expect(
      revealIdentity({
        reviewId: REVIEW_ID,
        staffUserId: STAFF_ID,
        reason: REASON,
        ipAddress: null,
        userAgent: null,
      })
    ).rejects.toThrow('insert failed')

    // Not merely "the promise rejected": the lookup never ran, so there was
    // never a name in memory to leak into a log line or an error payload.
    expect(lookUpIdentity).not.toHaveBeenCalled()
  })

  // The ordering the guarantee above rests on, asserted directly so that a
  // refactor which reverses the two calls fails here rather than only in the
  // failure-injection test above.
  it('writes the log before it reads the identity', async () => {
    const order: string[] = []
    createEvent.mockImplementation(async () => {
      order.push('log')
      return { id: 'evt-1' }
    })
    lookUpIdentity.mockImplementation(async () => {
      order.push('lookup')
      return identityRow()
    })

    await revealIdentity({
      reviewId: REVIEW_ID,
      staffUserId: STAFF_ID,
      reason: REASON,
      ipAddress: null,
      userAgent: null,
    })

    expect(order).toEqual(['log', 'lookup'])
  })

  // Both the log write and the identity read run on the transaction client, not
  // on the singleton. Called on the singleton, the read would survive a
  // rollback of the write next to it, which is the same hole the ordering above
  // closes, reached from the other side.
  it('runs both statements inside one transaction', async () => {
    await revealIdentity({
      reviewId: REVIEW_ID,
      staffUserId: STAFF_ID,
      reason: REASON,
      ipAddress: null,
      userAgent: null,
    })

    expect(prisma.$transaction).toHaveBeenCalledTimes(1)
    expect(lookUpIdentity.mock.calls[0][1]).toMatchObject({ __transaction: true })
  })

  it('refuses a reason below the floor without writing or looking up', async () => {
    await expect(
      revealIdentity({
        reviewId: REVIEW_ID,
        staffUserId: STAFF_ID,
        reason: 'because',
        ipAddress: null,
        userAgent: null,
      })
    ).rejects.toThrow(/RevealReasonError|reason/i)

    expect(createEvent).not.toHaveBeenCalled()
    expect(lookUpIdentity).not.toHaveBeenCalled()
  })

  /**
   * REGRESSION: the log row always carries a pseudonym.
   *
   * This replaced a test that asserted the opposite -- that a null pseudonym
   * was acceptable for a case profile whose mirror was never backfilled. It was
   * not a guard, it was permission. A null subjectId is not returned by the
   * accounting query that case_access_events_subjectId_createdAt_idx exists to
   * serve, so such a row drops out of "every time anybody was told who this
   * member is" while nothing fails, and the log under-reports for precisely the
   * members whose cases are oldest.
   *
   * The fixture's case profile carries an empty mirror, so this fails the
   * moment the reveal reads CovenantCaseProfile.subjectId again, or writes a
   * null from anywhere else.
   */
  it('REGRESSION: logs the pseudonym off the user, not the empty profile mirror', async () => {
    await revealIdentity({
      reviewId: REVIEW_ID,
      staffUserId: STAFF_ID,
      reason: REASON,
      ipAddress: null,
      userAgent: null,
    })

    const logged = createEvent.mock.calls[0][0].data
    expect(logged.subjectId).toBe(SUBJECT_ID)
    // Stated separately from the equality above so the failure message names
    // the actual defect -- a row that accounts for nobody -- rather than a
    // mismatched fixture value.
    expect(typeof logged.subjectId).toBe('string')
    expect(logged.reviewId).toBe(REVIEW_ID)
  })

  // The join the guarantee above rests on. Asserted at the query rather than
  // only at its result, so a refactor that stops selecting the user's pseudonym
  // fails here and says why, instead of failing wherever the null lands next.
  it('selects the pseudonym from the user record', async () => {
    await revealIdentity({
      reviewId: REVIEW_ID,
      staffUserId: STAFF_ID,
      reason: REASON,
      ipAddress: null,
      userAgent: null,
    })

    expect(findUnique.mock.calls[0][0].select.caseProfile.select).toMatchObject({
      userId: true,
      user: { select: { subjectId: true } },
    })
  })

  it('refuses a review id that names no case', async () => {
    findUnique.mockResolvedValue(null)

    await expect(
      revealIdentity({
        reviewId: 'nope',
        staffUserId: STAFF_ID,
        reason: REASON,
        ipAddress: null,
        userAgent: null,
      })
    ).rejects.toThrow(/ReviewNotFoundError|no review/i)

    expect(createEvent).not.toHaveBeenCalled()
    expect(lookUpIdentity).not.toHaveBeenCalled()
  })
})

describe('POST /api/admin/reviews/[reviewId]/identity', () => {
  it('refuses a caller with no session', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue(null)

    const res = await POST(post({ reason: REASON }), routeParams())

    expect(res.status).toBe(401)
    expect(createEvent).not.toHaveBeenCalled()
    expect(lookUpIdentity).not.toHaveBeenCalled()
  })

  // A signed-in member is not a reviewer. The identity behind a case is the one
  // thing the queue was rebuilt to withhold, so the role check is the same
  // STAFF/ADMIN/SUPER_ADMIN gate the rest of the admin surface uses.
  it('refuses a signed-in member who is not staff', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue({
      user: { id: 'member-9', email: 'member@test.invalid', role: 'MEMBER' },
    })

    const res = await POST(post({ reason: REASON }), routeParams())

    expect(res.status).toBe(401)
    expect(createEvent).not.toHaveBeenCalled()
    expect(lookUpIdentity).not.toHaveBeenCalled()
  })

  it('returns the identity and nothing else to a staff caller', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue(staffSession)

    const res = await POST(post({ reason: REASON }), routeParams())

    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({
      firstName: 'Ada',
      lastName: 'Okonkwo',
      email: 'ada@test.invalid',
    })
  })

  it('REGRESSION: a reason below the floor is a 400 that writes no row and looks nothing up', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue(staffSession)

    const res = await POST(post({ reason: 'because' }), routeParams())

    expect(res.status).toBe(400)
    expect(createEvent).not.toHaveBeenCalled()
    expect(lookUpIdentity).not.toHaveBeenCalled()
  })

  // Whitespace is not a reason either. Validating the untrimmed length would
  // admit ten spaces, which the database CHECK would then reject as a 500 --
  // the caller told nothing, and the reviewer left believing the system broke.
  it('counts the trimmed reason, so padding cannot buy the floor', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue(staffSession)

    const res = await POST(post({ reason: `  ${'a'.repeat(REASON_MIN_LENGTH - 1)}  ` }), routeParams())

    expect(res.status).toBe(400)
    expect(createEvent).not.toHaveBeenCalled()
  })

  // Padding is not only the ASCII space. A tab and a non-breaking space are
  // what a reason pasted out of a document or a spreadsheet actually arrives
  // wrapped in, `.trim()` removes both, and the database CHECK was widened to
  // remove exactly the same set -- so neither layer accepts what the other
  // refuses. Written as escapes rather than literal characters so the test says
  // which codepoints it means and so the file stays plain ASCII.
  it('counts tabs and non-breaking spaces as padding too', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue(staffSession)
    const TAB = String.fromCharCode(0x09)
    const NBSP = String.fromCharCode(0xa0)

    const res = await POST(
      post({ reason: `${TAB}${NBSP}${'a'.repeat(REASON_MIN_LENGTH - 1)}${NBSP}${TAB}` }),
      routeParams()
    )

    expect(res.status).toBe(400)
    expect(createEvent).not.toHaveBeenCalled()
  })

  // The body, not only the status. A ceiling rejection that says "at least ten
  // characters" tells a reviewer who wrote too much to write more, and the way
  // out of that dead end is to ask somebody with database access for the name
  // instead -- which is the unlogged path this endpoint exists to replace.
  it('refuses a reason past the ceiling, and says the ceiling is what was hit', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue(staffSession)

    const res = await POST(post({ reason: 'a'.repeat(REASON_MAX_LENGTH + 1) }), routeParams())

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({
      error: `A stated reason is at most ${REASON_MAX_LENGTH} characters.`,
    })
    expect(createEvent).not.toHaveBeenCalled()
  })

  it('refuses a body with no reason at all, and says nothing was stated', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue(staffSession)

    const res = await POST(post({}), routeParams())

    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/stated reason in the request body/)
    // Not the floor message: nothing was sent, so there is no length to fix.
    expect(body.error).not.toMatch(new RegExp(`at least ${REASON_MIN_LENGTH}`))
    expect(createEvent).not.toHaveBeenCalled()
  })

  it('tells a caller below the floor that it is the floor', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue(staffSession)

    const res = await POST(post({ reason: 'because' }), routeParams())

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({
      error: `Revealing a member's identity needs a stated reason of at least ${REASON_MIN_LENGTH} characters.`,
    })
  })

  // The columns are VarChar(45) and VarChar(300), and Postgres raises rather
  // than truncating. A raw header would therefore fail the log write -- and by
  // this route's own design a failed log write means no identity, so one member
  // behind a long proxy chain could never be identified at all.
  it('cuts the client headers to the widths the columns declare', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue(staffSession)

    await POST(
      post(
        { reason: REASON },
        {
          'x-forwarded-for': `${'a'.repeat(60)}, 198.51.100.4`,
          'user-agent': 'u'.repeat(500),
        }
      ),
      routeParams()
    )

    const logged = createEvent.mock.calls[0][0].data
    expect(logged.ipAddress).toHaveLength(45)
    expect(logged.userAgent).toHaveLength(300)
  })

  it('records the reveal against the staff member in the session', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue(staffSession)

    await POST(post({ reason: REASON }), routeParams())

    expect(createEvent.mock.calls[0][0].data.staffUserId).toBe(STAFF_ID)
  })

  it('is a 404 when the review does not exist', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue(staffSession)
    findUnique.mockResolvedValue(null)

    const res = await POST(post({ reason: REASON }), routeParams())

    expect(res.status).toBe(404)
    expect(createEvent).not.toHaveBeenCalled()
  })

  // A reviewer works one case at a time. A caller sweeping the queue for names
  // is the abuse this endpoint invites, and the rate limit is what makes that
  // expensive rather than instantaneous.
  it('refuses once the caller is rate limited', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue(staffSession)
    ;(rateLimit as jest.Mock).mockReturnValue({ success: false })

    const res = await POST(post({ reason: REASON }), routeParams())

    expect(res.status).toBe(429)
    expect(createEvent).not.toHaveBeenCalled()
    expect(lookUpIdentity).not.toHaveBeenCalled()
  })

  it('does not return a name when the log write fails', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue(staffSession)
    createEvent.mockRejectedValue(new Error('insert failed'))

    const res = await POST(post({ reason: REASON }), routeParams())

    expect(res.status).toBe(500)
    // Asserted as an exact body rather than as "does not contain a first name".
    // The old form sat behind the status assertion above and could never fail
    // on its own: a route that leaked a name would have returned 200 and failed
    // the line before. An exact match fails whenever anything joins the 500
    // body, whatever the status is.
    await expect(res.json()).resolves.toEqual({ error: 'Could not reveal that identity' })
    expect(lookUpIdentity).not.toHaveBeenCalled()
  })

  // The rate limit budgets identity extraction, so a request that never got
  // near an identity must not spend it. Ten typos locking a reviewer out of a
  // safeguarding call for a minute is a cost paid by the member in danger.
  it('does not spend the rate limit on a request that fails validation', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue(staffSession)

    const res = await POST(post({ reason: 'because' }), routeParams())

    expect(res.status).toBe(400)
    expect(rateLimit).not.toHaveBeenCalled()
  })

  it('spends the rate limit on a request that reaches a reveal', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue(staffSession)

    await POST(post({ reason: REASON }), routeParams())

    expect(rateLimit).toHaveBeenCalledTimes(1)
  })
})

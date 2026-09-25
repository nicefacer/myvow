/**
 * The queue's readers used to join User straight onto the case, so a name and
 * an email arrived beside riskLevel, crisisClassification, assessmentData and
 * knownFacts. CovenantCaseProfile.subjectId exists precisely so that does not
 * have to happen: the clinical content of a case can be worked on under a
 * pseudonym.
 *
 * These are staff-only endpoints, so nothing here was ever public. What the
 * join cost is the pseudonymisation itself: one compromised staff session
 * yielded identified clinical content rather than pseudonymous clinical
 * content, and no amount of care further down the page could undo that once
 * the identity had been fetched.
 */
jest.mock('@/lib/prisma', () => ({
  prisma: {
    humanReview: { findMany: jest.fn() },
    covenantCaseProfile: { findMany: jest.fn() },
  },
}))

import { prisma } from '@/lib/prisma'
import { listQueue, listEscalations } from '@/lib/reviews/queue'
import { formatDeterministicBrief } from '@/lib/reviews/brief'

/**
 * A real brief, not a hand-written stand-in.
 *
 * The two halves of this feature used to be tested against different strings --
 * this file wrote the banner shape by hand while the queue table's fixtures were
 * prose -- so neither could see that every real brief opened with the same four
 * words and that the table's one free-text column therefore carried nothing.
 * Generating the fixture keeps this side honest about what the application
 * actually stores.
 */
const DRAFTED_BRIEF = formatDeterministicBrief(
  {
    id: 'case-1',
    riskLevel: 'urgent',
    crisisClassification: 'HIGH_VOLATILITY',
    activePathway: 'RECONCILIATION',
    pathwayDay: 2,
    assessmentData: {
      primary_marriage_problem: { value: 'He has not spoken to her in nine days' },
    },
  },
  'He has not spoken to me in nine days.'
)

/**
 * Every key anywhere in a value, however deeply nested.
 *
 * The assertions below are written against keys rather than against values
 * because a value can be absent by luck -- a fixture with an empty name still
 * passes a check for the name's text -- while a key that exists at all is a
 * place identity can land the moment a real row has one.
 */
function deepKeys(value: unknown, acc: string[] = []): string[] {
  if (Array.isArray(value)) {
    for (const item of value) deepKeys(item, acc)
    return acc
  }
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      acc.push(key)
      deepKeys(nested, acc)
    }
  }
  return acc
}

const IDENTIFYING = /^(user|userId|firstName|lastName|email|name|phone)$/

/**
 * A row shaped the way Prisma would hand one back if somebody re-added the
 * join -- identity and all.
 *
 * The fixture carries what we are trying to keep out on purpose. A fixture
 * that held only the fields the mapper is supposed to return would pass
 * whether the mapper copied fields deliberately or spread the row through, and
 * spreading the row through is the exact regression these tests exist to catch.
 */
function prismaReviewRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'review-1',
    caseProfileId: 'case-1',
    reviewerId: 'staff-9',
    status: 'PENDING',
    priority: 'URGENT',
    dueAt: new Date('2026-09-14T10:00:00.000Z'),
    createdAt: new Date('2026-09-14T09:00:00.000Z'),
    claimedAt: null,
    submittedSummary: 'He has not spoken to me in nine days.',
    briefText: DRAFTED_BRIEF,
    caseProfile: {
      id: 'case-1',
      userId: 'user-7',
      subjectId: '11111111-2222-3333-4444-555555555555',
      riskLevel: 'urgent',
      user: { firstName: 'Mary', lastName: 'Okafor', email: 'mary@test.invalid' },
      restorationPlans: [
        {
          pathway: 'RECONCILIATION',
          days: [
            { completedAt: new Date('2026-09-12T09:00:00.000Z') },
            { completedAt: null },
            { completedAt: null },
          ],
        },
      ],
    },
    ...overrides,
  }
}

function prismaEscalationRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'case-1',
    userId: 'user-7',
    subjectId: '11111111-2222-3333-4444-555555555555',
    riskLevel: 'high',
    crisisClassification: 'physical danger',
    escalationStatus: 'PENDING',
    escalationReason: 'Member asked for a pastor tonight.',
    updatedAt: new Date('2026-09-14T09:30:00.000Z'),
    user: { firstName: 'Mary', lastName: 'Okafor', email: 'mary@test.invalid' },
    ...overrides,
  }
}

const findMany = () => prisma.humanReview.findMany as jest.Mock
const findManyCases = () => prisma.covenantCaseProfile.findMany as jest.Mock

beforeEach(() => {
  jest.clearAllMocks()
  findMany().mockResolvedValue([])
  findManyCases().mockResolvedValue([])
})

describe('listQueue', () => {
  // The whole point of the task. A reviewer working the list has no need of a
  // name, and a staff account that is compromised should yield pseudonymous
  // clinical content rather than identified clinical content.
  it('never selects a name, an email or a userId', async () => {
    await listQueue({})

    const serialised = JSON.stringify(findMany().mock.calls[0][0])
    expect(serialised).not.toMatch(/firstName|lastName|email/)
    expect(serialised).not.toMatch(/"user"\s*:/)
    expect(serialised).not.toMatch(/"userId"\s*:/)
  })

  // The select assertion above goes quiet the day somebody adds an `include`
  // or returns the row itself, because then nothing names the identity and it
  // arrives anyway. This one reads the rows the queue actually hands out.
  it('returns no identifying field on any row', async () => {
    findMany().mockResolvedValue([prismaReviewRow()])

    const rows = await listQueue({})

    expect(rows).toHaveLength(1)
    for (const key of deepKeys(rows)) expect(key).not.toMatch(IDENTIFYING)
    expect(JSON.stringify(rows)).not.toMatch(/Mary|Okafor|mary@test\.invalid|user-7/)
  })

  /**
   * A staff id is not identity, and the distinction is the one this module
   * turns on.
   *
   * What is kept out is the *subject* of the case: no relation to User on any
   * path, and never `caseProfile.userId`. `reviewerId` is a scalar column on
   * `human_reviews`, it names the pastor reading the queue rather than the
   * member it is about, and knowing which pastor holds a case says nothing
   * about whose marriage it is. Without it the page cannot tell whose claim a
   * CLAIMED row is, and completeReview refuses anybody but the holder -- so an
   * answer box on every claimed row collects a written clinical answer and
   * returns a 409.
   */
  it('carries the staff holder of the claim', async () => {
    findMany().mockResolvedValue([prismaReviewRow({ reviewerId: 'staff-9' })])

    const [row] = await listQueue({})

    expect(row.reviewerId).toBe('staff-9')
  })

  it('reports an unclaimed case as held by nobody, not by undefined', async () => {
    findMany().mockResolvedValue([prismaReviewRow({ reviewerId: null })])

    const [row] = await listQueue({})

    expect(row.reviewerId).toBeNull()
  })

  // The holder is read straight off the review row. It must never become a
  // reason to reach through caseProfile for a person -- the reveal, keyed on
  // subjectRef and logged, stays the only way to a name.
  it('reads the holder as a scalar and still joins nothing to User', async () => {
    await listQueue({})

    const select = findMany().mock.calls[0][0].select
    expect(select.reviewerId).toBe(true)
    expect(select.caseProfile.select.user).toBeUndefined()
    expect(select.caseProfile.select.userId).toBeUndefined()
  })

  it('carries the clinical content a reviewer came for', async () => {
    findMany().mockResolvedValue([prismaReviewRow()])

    const [row] = await listQueue({})

    expect(row.id).toBe('review-1')
    expect(row.priority).toBe('URGENT')
    expect(row.status).toBe('PENDING')
    expect(row.riskLevel).toBe('urgent')
    expect(row.brief).toContain('Urgency / Risk Tier: URGENT')
    expect(row.briefSource).toBe('BRIEF')
    expect(row.dueAt).toEqual(new Date('2026-09-14T10:00:00.000Z'))
  })

  /**
   * The line the page will actually show, checked here rather than only in the
   * table's own suite.
   *
   * QueueTable renders the first non-empty line of this string. A brief that
   * opens with anything constant makes that column identical on every
   * brief-bearing row, which is what it did.
   */
  it('hands the page a first line that describes this case', async () => {
    findMany().mockResolvedValue([prismaReviewRow()])

    const [row] = await listQueue({})

    expect(row.brief.split('\n')[0]).toBe(
      'Presenting Concern: He has not spoken to her in nine days'
    )
  })

  // subjectId is the pseudonym mirrored from the User row. Using it rather
  // than the userId is what makes the row referable without being identified.
  it('refers to the member by the pseudonym, not by the user id', async () => {
    findMany().mockResolvedValue([prismaReviewRow()])

    const [row] = await listQueue({})

    expect(row.subjectRef).toBe('11111111-2222-3333-4444-555555555555')
    expect(row.subjectRefKind).toBe('SUBJECT')
  })

  // Profiles created before the pseudonym was mirrored have no subjectId. The
  // row still has to be referable, and the one identifier that is certainly
  // not identifying is the review's own id.
  it('falls back to the review id, never to identity, on a legacy row', async () => {
    findMany().mockResolvedValue([
      prismaReviewRow({ caseProfile: { ...prismaReviewRow().caseProfile, subjectId: null } }),
    ])

    const [row] = await listQueue({})

    expect(row.subjectRef).toBe('review-1')
    expect(row.subjectRefKind).toBe('ROW')
  })

  // A row whose ref is the row's own id names one request, not one person, so
  // a reviewer must not read two such rows as two different members. The kind
  // is what lets the page say so.
  it('marks a fallback ref so it is not mistaken for a stable pseudonym', async () => {
    findMany().mockResolvedValue([
      prismaReviewRow({ caseProfile: { ...prismaReviewRow().caseProfile, subjectId: null } }),
      prismaReviewRow({
        id: 'review-2',
        caseProfile: { ...prismaReviewRow().caseProfile, subjectId: null },
      }),
    ])

    const rows = await listQueue({})

    expect(rows.map((r) => r.subjectRefKind)).toEqual(['ROW', 'ROW'])
    expect(rows[0].subjectRef).not.toBe(rows[1].subjectRef)
  })

  /**
   * Older requests were made before a brief was drafted at request time. Their
   * only description of the case is what the member wrote, and a queue row with
   * nothing written on it cannot be triaged at all -- which is why the note is
   * still carried rather than replaced with "brief unavailable", and why it is
   * labelled rather than left to look like a clinical document.
   *
   * One column held our own synthesis and an unreviewed string a browser sent
   * us, under a header that was honest for one of them.
   */
  it('shows what the member wrote when no brief was drafted, and says so', async () => {
    findMany().mockResolvedValue([prismaReviewRow({ briefText: null })])

    const [row] = await listQueue({})

    expect(row.brief).toBe('He has not spoken to me in nine days.')
    expect(row.briefSource).toBe('MEMBER_NOTE')
  })

  // A brief column that is present but empty would otherwise be labelled as a
  // clinical document and read as "this case has nothing in it" rather than as
  // "the brief did not get written".
  it('treats an empty brief as no brief at all', async () => {
    findMany().mockResolvedValue([prismaReviewRow({ briefText: '   ' })])

    const [row] = await listQueue({})

    expect(row.brief).toBe('He has not spoken to me in nine days.')
    expect(row.briefSource).toBe('MEMBER_NOTE')
  })

  it('reports plan progress, which is case context and carries no identity', async () => {
    findMany().mockResolvedValue([prismaReviewRow()])

    const [row] = await listQueue({})

    expect(row.plan).toEqual({ pathway: 'RECONCILIATION', completedDays: 1, totalDays: 3 })
  })

  it('has no plan when the member has not started one', async () => {
    findMany().mockResolvedValue([
      prismaReviewRow({ caseProfile: { ...prismaReviewRow().caseProfile, restorationPlans: [] } }),
    ])

    const [row] = await listQueue({})

    expect(row.plan).toBeNull()
  })

  // Worst first, then most overdue first. The Postgres enum is declared
  // URGENT, HIGH, NORMAL, so ascending on the column is ascending in danger.
  it('orders by priority and then by the deadline', async () => {
    await listQueue({})

    const orderBy = findMany().mock.calls[0][0].orderBy
    expect(orderBy).toEqual([{ priority: 'asc' }, { dueAt: 'asc' }])
  })

  it('filters by status when asked, and lists everything when not', async () => {
    await listQueue({ status: 'PENDING' })
    expect(findMany().mock.calls[0][0].where).toEqual({ status: 'PENDING' })

    await listQueue({})
    expect(findMany().mock.calls[1][0].where).toBeUndefined()
  })
})

describe('listEscalations', () => {
  it('never selects a name, an email or a userId', async () => {
    await listEscalations()

    const serialised = JSON.stringify(findManyCases().mock.calls[0][0])
    expect(serialised).not.toMatch(/firstName|lastName|email/)
    expect(serialised).not.toMatch(/"user"\s*:/)
    expect(serialised).not.toMatch(/"userId"\s*:/)
  })

  it('returns no identifying field on any row', async () => {
    findManyCases().mockResolvedValue([prismaEscalationRow()])

    const rows = await listEscalations()

    expect(rows).toHaveLength(1)
    for (const key of deepKeys(rows)) expect(key).not.toMatch(IDENTIFYING)
    expect(JSON.stringify(rows)).not.toMatch(/Mary|Okafor|mary@test\.invalid|user-7/)
  })

  it('keeps the escalation content staff act on', async () => {
    findManyCases().mockResolvedValue([prismaEscalationRow()])

    const [row] = await listEscalations()

    expect(row.subjectRef).toBe('11111111-2222-3333-4444-555555555555')
    expect(row.escalationStatus).toBe('PENDING')
    expect(row.escalationReason).toBe('Member asked for a pastor tonight.')
    expect(row.riskLevel).toBe('high')
    expect(row.crisisClassification).toBe('physical danger')
  })

  it('falls back to the case id, never to identity, on a legacy row', async () => {
    findManyCases().mockResolvedValue([prismaEscalationRow({ subjectId: null })])

    const [row] = await listEscalations()

    expect(row.subjectRef).toBe('case-1')
    expect(row.subjectRefKind).toBe('ROW')
  })

  it('lists only the cases that actually escalated', async () => {
    await listEscalations()

    expect(findManyCases().mock.calls[0][0].where).toEqual({ escalationStatus: { not: null } })
  })
})

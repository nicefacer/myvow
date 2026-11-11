/**
 * @jest-environment node
 */

/**
 * What a member's own data export is allowed to hand back.
 *
 * Two of the reads behind this endpoint were bare Prisma calls with no `select`,
 * and their rows were spread whole into the JSON. That is the hazard
 * src/lib/reviews/queue.ts names -- "never a bare spread of a Prisma row into
 * the result... a spread is how identity comes back silently" -- arrived at from
 * the other direction. The review-queue slice then added five columns to
 * `human_reviews`, and a member's self-service download quietly began carrying
 * the clinical brief written about her and the staff account id holding her
 * case. Nothing in the route named either; nothing had to.
 *
 * The design of that slice is that a reviewer reaches a member only through a
 * reason-gated, logged reveal. The reverse direction had no gate at all.
 *
 * So these tests are about the SHAPE of the payload rather than about any one
 * field. A shape test fails when a future migration adds a column and somebody
 * reaches for a spread again, which is the failure mode -- an assertion that
 * only checked today's field names would not.
 */
jest.mock('next-auth', () => ({ getServerSession: jest.fn() }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))
jest.mock('@/lib/prisma', () => {
  return {
    prisma: {
      user: { findUnique: jest.fn() },
      covenantCaseProfile: { findUnique: jest.fn() },
      covenantSubscription: { findUnique: jest.fn() },
      restorationPlan: { findMany: jest.fn() },
      journalEntry: { findMany: jest.fn() },
      weeklyCheckIn: { findMany: jest.fn() },
      marriageEvent: { findMany: jest.fn() },
      covenantCommunityPost: { findMany: jest.fn() },
      covenantCommunityComment: { findMany: jest.fn() },
      covenantPayment: { findMany: jest.fn() },
      chatFeedback: { findMany: jest.fn() },
      xPEvent: { findMany: jest.fn() },
      userBadge: { findMany: jest.fn() },
      streak: { findUnique: jest.fn() },
      humanReview: { findMany: jest.fn() },
      conversationAgreement: { findMany: jest.fn() },
    },
  }
})
// The route reads covenant_case_profiles, covenant_subscriptions,
// journal_entries and streaks (Phase-1 RLS tables, Slice 7) through
// withRls() rather than the plain `prisma` mocked above. Route withRls's
// callback straight at that same mock so the existing per-table jest.fn()s
// above still see the calls and still control what comes back -- a real
// withRls would instead open a genuine (unmockable) database connection,
// which this unit test neither has nor wants.
jest.mock('@/lib/rls', () => ({
  withRls: (_userId: unknown, _role: unknown, fn: (tx: unknown) => unknown) =>
    fn(jest.requireMock('@/lib/prisma').prisma),
}))

import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { GET } from '@/app/api/chatrestore/account/export/route'

const USER_ID = 'member-1'

const reviews = () => prisma.humanReview.findMany as jest.Mock
const profile = () => prisma.covenantCaseProfile.findUnique as jest.Mock

/**
 * A review row shaped the way Prisma would hand one back if the `select` were
 * dropped -- the staff holder and the clinical brief included.
 *
 * The fixture carries what must not come out on purpose. One that held only the
 * permitted fields would pass whether the route mapped them deliberately or
 * spread the row through, and the spread is the regression.
 */
function prismaReviewRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'rev-1',
    caseProfileId: 'case-1',
    reviewerId: 'staff-9',
    status: 'COMPLETED',
    priority: 'URGENT',
    dueAt: new Date('2026-09-15T13:00:00.000Z'),
    claimedAt: new Date('2026-09-15T12:10:00.000Z'),
    completedAt: new Date('2026-09-15T12:40:00.000Z'),
    cancelledAt: null,
    createdAt: new Date('2026-09-15T12:00:00.000Z'),
    updatedAt: new Date('2026-09-15T12:40:00.000Z'),
    submittedSummary: 'He has not spoken to me in nine days.',
    reviewerFeedback: 'We spoke this afternoon and agreed a plan for the week.',
    briefText:
      'Presenting Concern: Emotional distance and suspicion of infidelity\n' +
      'Urgency / Risk Tier: URGENT\n' +
      'Crisis Classification: HIGH_VOLATILITY\n' +
      '- Immediate stabilization, emotional de-escalation, and boundary containment.',
    briefGeneratedAt: new Date('2026-09-15T12:00:05.000Z'),
    briefModel: 'clinical-intake-brief-v1',
    ...overrides,
  }
}

function prismaProfileRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'case-1',
    userId: USER_ID,
    subjectId: '11111111-2222-3333-4444-555555555555',
    consentAcknowledgedAt: new Date('2026-09-01T09:00:00.000Z'),
    originContextClass: 'PERSONAL_SUPPORT',
    status: 'ACTIVE',
    assessmentData: { primary_marriage_problem: { value: 'Emotional distance' } },
    activePathway: 'RECONCILIATION',
    pathwayDay: 2,
    pathwayStartDate: new Date('2026-09-13T09:00:00.000Z'),
    denominationalPreference: null,
    riskLevel: 'urgent',
    knownFacts: null,
    crisisClassification: 'HIGH_VOLATILITY',
    escalationStatus: 'PENDING',
    escalationReason: 'Member asked for a pastor tonight.',
    createdAt: new Date('2026-09-01T09:00:00.000Z'),
    updatedAt: new Date('2026-09-15T12:00:00.000Z'),
    ...overrides,
  }
}

async function payload(): Promise<Record<string, any>> {
  const res = await GET()
  return JSON.parse(await res.text())
}

beforeEach(() => {
  jest.clearAllMocks()
  ;(getServerSession as jest.Mock).mockResolvedValue({ user: { id: USER_ID } })

  for (const model of [
    'restorationPlan',
    'journalEntry',
    'weeklyCheckIn',
    'marriageEvent',
    'covenantCommunityPost',
    'covenantCommunityComment',
    'covenantPayment',
    'chatFeedback',
    'xPEvent',
    'userBadge',
    'humanReview',
    'conversationAgreement',
  ] as const) {
    ;((prisma as any)[model].findMany as jest.Mock).mockResolvedValue([])
  }
  ;(prisma.user.findUnique as jest.Mock).mockResolvedValue({
    id: USER_ID,
    email: 'member@example.invalid',
    firstName: 'Mary',
    lastName: 'Okafor',
  })
  ;(prisma.covenantSubscription.findUnique as jest.Mock).mockResolvedValue(null)
  ;(prisma.streak.findUnique as jest.Mock).mockResolvedValue(null)
  profile().mockResolvedValue(prismaProfileRow())
})

describe('who the export belongs to', () => {
  it('refuses a caller with no session', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue(null)

    const res = await GET()

    expect(res.status).toBe(401)
    expect(reviews()).not.toHaveBeenCalled()
  })
})

describe('the reviews in a member export', () => {
  /**
   * The select is asserted as well as the output, because the two fail
   * differently. Reading a column the export does not print still pulls a
   * clinician's handover and a staff id into the process that serialises the
   * download, and the next person to add a field there will reach for what is
   * already in scope.
   */
  it('never reads the reviewer or the brief text out of the database', async () => {
    await GET()

    const select = reviews().mock.calls[0][0].select
    expect(select).toBeDefined()
    expect(select.reviewerId).toBeUndefined()
    expect(select.briefText).toBeUndefined()
  })

  /**
   * The profile query is asserted on its `select` and not on the payload,
   * because for this one the select IS the guarantee: the route hands the row
   * through as Prisma shaped it, and a mock cannot narrow a row the way the
   * database does. What a test can hold is that a named list exists at all --
   * without it, a column added by the next migration joins the download on its
   * own, which is how `riskLevel` became a graded value on every case and
   * started travelling.
   */
  it('names the profile columns it wants instead of taking the row', async () => {
    await GET()

    const select = profile().mock.calls[0][0].select
    expect(select).toBeDefined()
    expect(select.userId).toBeUndefined()
    // Her own clinical record is in the export; the select is about deciding,
    // not about withholding.
    expect(select.riskLevel).toBe(true)
    expect(select.assessmentData).toBe(true)
  })

  /**
   * The load-bearing one. Fed a row with everything on it -- the way Prisma
   * answers when a `select` is dropped -- nothing that is not the member's own
   * may appear anywhere in the JSON.
   */
  it('hands back neither the staff holder nor the clinical brief', async () => {
    reviews().mockResolvedValue([prismaReviewRow()])

    const body = await payload()
    const serialised = JSON.stringify(body)

    expect(serialised).not.toMatch(/staff-9/)
    expect(serialised).not.toMatch(/reviewerId/)
    expect(serialised).not.toMatch(/briefText/)
    expect(serialised).not.toMatch(/boundary containment/)
    expect(serialised).not.toMatch(/Crisis Classification: HIGH_VOLATILITY/)
  })

  /**
   * Excluding the brief is not the same as pretending it does not exist. A
   * member has a right to know what records are held about her; what the
   * decision above turns on is that a clinician-to-clinician handover should
   * reach her with a person present, not in an unattended download.
   */
  it('tells the member a brief exists, when it was drafted, and how to get it', async () => {
    reviews().mockResolvedValue([prismaReviewRow()])

    const [review] = (await payload()).humanReviews

    expect(review.clinicalBrief.exists).toBe(true)
    expect(review.clinicalBrief.draftedAt).toBe('2026-09-15T12:00:05.000Z')
    expect(review.clinicalBrief.draftedBy).toBe('clinical-intake-brief-v1')
    expect(review.clinicalBrief.howToObtain).toMatch(/care team/)
  })

  it('says so plainly when no brief was ever drafted', async () => {
    reviews().mockResolvedValue([
      prismaReviewRow({ briefGeneratedAt: null, briefModel: null, briefText: null }),
    ])

    const [review] = (await payload()).humanReviews

    expect(review.clinicalBrief).toEqual({ exists: false })
  })

  /**
   * The line is drawn at other people's identities and at one clinical
   * document, not around the uncomfortable parts. Everything the member wrote
   * and everything written back to her is in the download.
   */
  it('keeps what the member wrote and what she was told', async () => {
    reviews().mockResolvedValue([prismaReviewRow()])

    const [review] = (await payload()).humanReviews

    expect(review.yourRequest).toBe('He has not spoken to me in nine days.')
    expect(review.reviewerAnswer).toBe(
      'We spoke this afternoon and agreed a plan for the week.'
    )
    expect(review.status).toBe('COMPLETED')
    expect(review.priority).toBe('URGENT')
  })

  /**
   * The shape itself, pinned. A spread of a future Prisma row would add keys
   * here without anybody naming them, which is exactly how `reviewerId` and
   * `briefText` arrived in the first place.
   */
  it('carries these fields and no others', async () => {
    reviews().mockResolvedValue([prismaReviewRow()])

    const [review] = (await payload()).humanReviews

    expect(Object.keys(review).sort()).toEqual(
      [
        'cancelledAt',
        'claimedAt',
        'clinicalBrief',
        'completedAt',
        'createdAt',
        'dueAt',
        'id',
        'priority',
        'reviewerAnswer',
        'status',
        'updatedAt',
        'yourRequest',
      ].sort()
    )
  })
})

describe('the case profile in a member export', () => {
  // The member's own clinical record: her assessment, her grade, her
  // escalation. Held back only where it names somebody else.
  it('carries her own case content', async () => {
    const body = await payload()

    expect(body.caseProfile.riskLevel).toBe('urgent')
    expect(body.caseProfile.crisisClassification).toBe('HIGH_VOLATILITY')
    expect(body.caseProfile.assessmentData).toEqual({
      primary_marriage_problem: { value: 'Emotional distance' },
    })
  })

  it('still identifies the member by their own account id', async () => {
    const body = await payload()

    expect(body.user.id).toBe(USER_ID)
  })
})

/**
 * Agreements made in conversation (2026-11-06). What the member agreed to is
 * theirs and goes in the export; the reference staff quote is not -- the
 * owner's rule is that the member is never shown it.
 */
describe('the conversation agreements in a member export', () => {
  it('opens each summary and leaves the reference out', async () => {
    const { encryptToBytes } = jest.requireActual('@/lib/encryption') as typeof import('@/lib/encryption')
    ;((prisma as any).conversationAgreement.findMany as jest.Mock).mockResolvedValue([
      {
        kind: 'assignment',
        encryptedSummary: encryptToBytes('Agreed to pray together on Sunday.'),
        conversationId: 'thread-1',
        createdAt: new Date('2026-11-05T10:00:00Z'),
      },
    ])
    const body = await payload()

    expect(body.conversationAgreements).toEqual([
      {
        kind: 'assignment',
        summary: 'Agreed to pray together on Sunday.',
        conversationId: 'thread-1',
        createdAt: '2026-11-05T10:00:00.000Z',
      },
    ])
    expect(JSON.stringify(body)).not.toMatch(/AGR-/)
  })

  it('never selects the reference code from the database', async () => {
    await payload()
    const args = ((prisma as any).conversationAgreement.findMany as jest.Mock).mock.calls[0][0]
    expect(args.select).toEqual({ kind: true, encryptedSummary: true, conversationId: true, createdAt: true })
  })
})

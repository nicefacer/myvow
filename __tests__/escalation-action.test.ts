/**
 * The server action behind the "ask for a person" button.
 *
 * There are two places in this codebase that put a row into the review queue --
 * this action and POST /api/chatrestore/request-review -- and they derive the
 * queue position independently. Only one of them being tested is the same as
 * neither being tested: whichever one is not covered can lose its `priority`
 * field with the suite still green, and `priority` is protected by nothing at
 * the database level the way `dueAt`'s NOT NULL protects it.
 *
 * What is asserted here is the single observable behaviour the derivation
 * exists to produce: a member the assistant graded `urgent` enters the queue at
 * URGENT, on the urgent clock, rather than at the bottom with a 24-hour one.
 */
jest.mock('next-auth', () => ({ getServerSession: jest.fn() }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))
jest.mock('@/lib/prisma', () => ({
  prisma: {
    user: { findUnique: jest.fn() },
    covenantCaseProfile: { findUnique: jest.fn() },
    humanReview: { create: jest.fn() },
  },
}))

import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { SLA_MINUTES } from '@/lib/reviews/priority'
import { requestHumanReview } from '@/app/actions/escalation'

const signedIn = { user: { email: 'member@test.invalid' } }

/**
 * A case profile with both assessment columns spelled out, because they are
 * `String?` in the schema and `string | null` in priorityFor's declared input.
 * A fixture that leaves them off passes `undefined` and only works by accident.
 */
function caseProfile(
  overrides: Partial<{ riskLevel: string | null; crisisClassification: string | null }> = {}
) {
  return {
    id: 'case-me',
    userId: 'me',
    riskLevel: null as string | null,
    crisisClassification: null as string | null,
    ...overrides,
  }
}

beforeEach(() => {
  jest.clearAllMocks()
})

async function createdRow(profile: ReturnType<typeof caseProfile>) {
  ;(getServerSession as jest.Mock).mockResolvedValue(signedIn)
  ;(prisma.user.findUnique as jest.Mock).mockResolvedValue({ id: 'me' })
  ;(prisma.covenantCaseProfile.findUnique as jest.Mock).mockResolvedValue(profile)
  ;(prisma.humanReview.create as jest.Mock).mockResolvedValue({ id: 'rev-1' })

  await requestHumanReview('case-me', 'Please look at this.')

  return (prisma.humanReview.create as jest.Mock).mock.calls[0][0].data
}

describe('requestHumanReview', () => {
  it('admits an urgent case at URGENT, on the urgent clock', async () => {
    const data = await createdRow(caseProfile({ riskLevel: 'urgent' }))

    expect(data.priority).toBe('URGENT')
    expect(data.dueAt.getTime() - data.createdAt.getTime()).toBe(SLA_MINUTES.URGENT * 60_000)
  })

  it('admits an ungraded case at NORMAL, on the day clock', async () => {
    const data = await createdRow(caseProfile())

    expect(data.priority).toBe('NORMAL')
    expect(data.dueAt.getTime() - data.createdAt.getTime()).toBe(SLA_MINUTES.NORMAL * 60_000)
  })

  // The two columns are snapshots from different turns and can disagree. The
  // worse of the two has to reach the row: under-reading danger costs a person,
  // over-reading it costs a reviewer ten minutes.
  it('takes the worse of the two signals', async () => {
    const data = await createdRow(
      caseProfile({ riskLevel: 'low', crisisClassification: 'domestic violence' })
    )

    expect(data.priority).toBe('URGENT')
  })

  // Ownership, not queue position, but it is the reason this action reads the
  // profile by id at all and nothing else asserts it.
  it('refuses a case that belongs to someone else', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue(signedIn)
    ;(prisma.user.findUnique as jest.Mock).mockResolvedValue({ id: 'me' })
    ;(prisma.covenantCaseProfile.findUnique as jest.Mock).mockResolvedValue({
      ...caseProfile({ riskLevel: 'urgent' }),
      userId: 'someone-else',
    })

    await expect(requestHumanReview('case-me', 'anything')).rejects.toThrow()
    expect(prisma.humanReview.create).not.toHaveBeenCalled()
  })
})

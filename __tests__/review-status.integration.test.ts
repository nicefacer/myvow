/**
 * @jest-environment node
 */

/**
 * The review queue's states are only as good as the columns that back them.
 *
 * `ReviewStatus` stops the queue being spelled four ways, and
 * `@/lib/reviews/status` stops a case moving to a state it cannot reach from.
 * Neither can stop a row whose columns contradict its own state: a CLAIMED case
 * naming no reviewer, or a COMPLETED one that never records when it finished.
 * Such a row is not a typo -- it is a case that looks answered to a query and
 * is answerable by nobody, which is precisely what a person waiting for a
 * reviewer would be harmed by. Only the database can refuse it, because a
 * script, a console or a future caller can all bypass the application.
 *
 * Every rejection below is paired with the corrected row being admitted. A
 * suite that only proved rejection would pass just as happily against a
 * constraint that refused everything, including the states the queue needs.
 *
 * Rejections are matched against the constraint name rather than merely
 * asserting that something threw, so a broken fixture failing for an unrelated
 * reason cannot masquerade as the guard working.
 *
 * Seeds its own users and case profile in beforeAll rather than relying on any
 * seed script: analytics-queries.integration.test.ts truncates every table in
 * myvow_test in its own beforeAll to stay hermetic regardless of jest's file
 * order, so a suite depending on an external seed would pass or fail depending
 * on which ran first. Unlike the append-only ledgers, nothing here is immutable,
 * so this file does tear down what it wrote.
 *
 * DATABASE_URL is repointed at myvow_test before the module under test is
 * imported, because PrismaClient constructs at import time and reads it once.
 */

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
const { PrismaClient } = require('@prisma/client')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

const RUN = Date.now()
const CONSTRAINT = /human_reviews_status_fields_agree/

const CLAIMED_AT = new Date('2026-05-05T00:00:00Z')
const FINISHED_AT = new Date('2026-05-06T00:00:00Z')

// "dueAt" is NOT NULL with no default, so every fixture row has to carry one.
// A fixed value rather than a computed deadline: nothing in this file is about
// the SLA, and a fixture that quietly depended on SLA_MINUTES would start
// failing here the day someone shortened a window.
const DUE_AT = new Date('2026-05-06T00:00:00Z')

let caseProfileId: string
let reviewerId: string
const userIds: string[] = []

async function disposableUser(label: string): Promise<string> {
  const user = await prisma.user.create({
    data: {
      email: `review-status-${label}-${RUN}@test.invalid`,
      firstName: 'Fixture',
      lastName: 'Member',
    },
    select: { id: true },
  })
  userIds.push(user.id)
  return user.id
}

function review(overrides: Record<string, unknown> = {}) {
  return {
    caseProfileId,
    submittedSummary: 'fixture summary, not a real request for review',
    dueAt: DUE_AT,
    ...overrides,
  }
}

beforeAll(async () => {
  const memberId = await disposableUser('member')
  reviewerId = await disposableUser('reviewer')

  const profile = await prisma.covenantCaseProfile.create({
    data: { userId: memberId },
    select: { id: true },
  })
  caseProfileId = profile.id
})

afterAll(async () => {
  // human_reviews holds a Restrict foreign key on the case profile, and the
  // profile one on the user, so the order here is not cosmetic.
  await prisma.humanReview.deleteMany({ where: { caseProfileId } })
  await prisma.covenantCaseProfile.deleteMany({ where: { id: caseProfileId } })
  await prisma.user.deleteMany({ where: { id: { in: userIds } } })
  await prisma.$disconnect()
})

describe('human_reviews CLAIMED requires a reviewer', () => {
  it('refuses a claimed row that names nobody', async () => {
    await expect(
      prisma.humanReview.create({
        data: review({ status: 'CLAIMED', claimedAt: CLAIMED_AT }),
      })
    ).rejects.toThrow(CONSTRAINT)
  })

  // The same row with the reviewer filled in. Without this the rejection above
  // would be equally satisfied by a constraint that refused every CLAIMED row.
  it('admits a claimed row that names its reviewer', async () => {
    const claimed = await prisma.humanReview.create({
      data: review({ status: 'CLAIMED', claimedAt: CLAIMED_AT, reviewerId }),
    })
    expect(claimed.status).toBe('CLAIMED')
    expect(claimed.reviewerId).toBe(reviewerId)
  })
})

describe('human_reviews COMPLETED requires a completion time', () => {
  it('refuses a completed row that never says when it finished', async () => {
    await expect(
      prisma.humanReview.create({
        data: review({ status: 'COMPLETED', claimedAt: CLAIMED_AT, reviewerId }),
      })
    ).rejects.toThrow(CONSTRAINT)
  })

  it('refuses a completed row that was never claimed', async () => {
    await expect(
      prisma.humanReview.create({
        data: review({ status: 'COMPLETED', completedAt: FINISHED_AT, reviewerId }),
      })
    ).rejects.toThrow(CONSTRAINT)
  })

  // A completed case that also records a cancellation is two answers to the
  // same question, and every count of one disagrees with every count of the
  // other. The state a row is in has to be readable from one column.
  it('refuses a completed row that also says it was cancelled', async () => {
    await expect(
      prisma.humanReview.create({
        data: review({
          status: 'COMPLETED',
          claimedAt: CLAIMED_AT,
          completedAt: FINISHED_AT,
          cancelledAt: FINISHED_AT,
          reviewerId,
        }),
      })
    ).rejects.toThrow(CONSTRAINT)
  })

  it('admits a completed row carrying its reviewer and both timestamps', async () => {
    const completed = await prisma.humanReview.create({
      data: review({
        status: 'COMPLETED',
        claimedAt: CLAIMED_AT,
        completedAt: FINISHED_AT,
        reviewerId,
        reviewerFeedback: 'fixture feedback',
      }),
    })
    expect(completed.status).toBe('COMPLETED')
    expect(completed.completedAt).toEqual(FINISHED_AT)
  })
})

describe('human_reviews PENDING is untouched by anybody', () => {
  it('refuses a pending row that already names a reviewer', async () => {
    await expect(
      prisma.humanReview.create({ data: review({ status: 'PENDING', reviewerId }) })
    ).rejects.toThrow(CONSTRAINT)
  })

  // A reviewer without a claim time is the other half of the same lie, and it
  // is the shape an update that sets one column and forgets the other produces.
  it('refuses a pending row carrying a claim time', async () => {
    await expect(
      prisma.humanReview.create({ data: review({ status: 'PENDING', claimedAt: CLAIMED_AT }) })
    ).rejects.toThrow(CONSTRAINT)
  })

  it('admits a bare pending row, which is what asking for a reviewer creates', async () => {
    // The fixture passes no status, so this is the column default doing the
    // work: asking for a reviewer must land in the queue, not beside it.
    const pending = await prisma.humanReview.create({ data: review() })
    expect(pending.status).toBe('PENDING')
  })
})

describe('human_reviews CANCELLED records when it left the queue', () => {
  it('refuses a cancelled row with no cancellation time', async () => {
    await expect(
      prisma.humanReview.create({ data: review({ status: 'CANCELLED' }) })
    ).rejects.toThrow(CONSTRAINT)
  })

  // The mirror of the completed-and-cancelled row above. A cancelled case may
  // still name the reviewer who opened it, because CLAIMED -> CANCELLED is a
  // real transition; what it may not carry is a completion it never had.
  it('refuses a cancelled row that also says it was completed', async () => {
    await expect(
      prisma.humanReview.create({
        data: review({
          status: 'CANCELLED',
          claimedAt: CLAIMED_AT,
          completedAt: FINISHED_AT,
          cancelledAt: FINISHED_AT,
          reviewerId,
        }),
      })
    ).rejects.toThrow(CONSTRAINT)
  })

  // Cancelling deliberately does not require a reviewer: a request withdrawn
  // before anyone reached it still has to be able to leave the queue.
  it('admits a cancelled row that was never claimed', async () => {
    const cancelled = await prisma.humanReview.create({
      data: review({ status: 'CANCELLED', cancelledAt: FINISHED_AT }),
    })
    expect(cancelled.status).toBe('CANCELLED')
    expect(cancelled.cancelledAt).toEqual(FINISHED_AT)
  })

  // And the same row keeping the reviewer who opened it, so the rejection above
  // cannot be satisfied by a constraint that simply refuses a named reviewer.
  it('admits a cancelled row that a reviewer had already claimed', async () => {
    const cancelled = await prisma.humanReview.create({
      data: review({
        status: 'CANCELLED',
        claimedAt: CLAIMED_AT,
        cancelledAt: FINISHED_AT,
        reviewerId,
      }),
    })
    expect(cancelled.status).toBe('CANCELLED')
    expect(cancelled.reviewerId).toBe(reviewerId)
  })
})

/**
 * The states are reached by updating a row, not by inserting one, and that is
 * the path the application will actually take. An UPDATE that moves the status
 * and forgets a timestamp is the realistic mistake; an INSERT of a malformed
 * row is not.
 */
describe('human_reviews constraint holds across an update', () => {
  it('refuses a claim that sets the status without the reviewer', async () => {
    const waiting = await prisma.humanReview.create({ data: review() })

    await expect(
      prisma.humanReview.update({
        where: { id: waiting.id },
        data: { status: 'CLAIMED', claimedAt: CLAIMED_AT },
      })
    ).rejects.toThrow(CONSTRAINT)

    const unchanged = await prisma.humanReview.findUnique({ where: { id: waiting.id } })
    expect(unchanged.status).toBe('PENDING')
  })

  it('admits a claim that sets both, then a completion on top of it', async () => {
    const waiting = await prisma.humanReview.create({ data: review() })

    const claimed = await prisma.humanReview.update({
      where: { id: waiting.id },
      data: { status: 'CLAIMED', claimedAt: CLAIMED_AT, reviewerId },
    })
    expect(claimed.status).toBe('CLAIMED')

    const completed = await prisma.humanReview.update({
      where: { id: waiting.id },
      data: { status: 'COMPLETED', completedAt: FINISHED_AT },
    })
    expect(completed.status).toBe('COMPLETED')
    expect(completed.claimedAt).toEqual(CLAIMED_AT)
  })

  // The exact shape a cancel route writes if it sets the new columns and leaves
  // the old ones alone, which is what an UPDATE does unless told otherwise. The
  // row would read as cancelled while still counting as completed.
  it('refuses a cancellation laid on top of a completed case', async () => {
    const waiting = await prisma.humanReview.create({ data: review() })
    await prisma.humanReview.update({
      where: { id: waiting.id },
      data: { status: 'CLAIMED', claimedAt: CLAIMED_AT, reviewerId },
    })
    await prisma.humanReview.update({
      where: { id: waiting.id },
      data: { status: 'COMPLETED', completedAt: FINISHED_AT },
    })

    await expect(
      prisma.humanReview.update({
        where: { id: waiting.id },
        data: { status: 'CANCELLED', cancelledAt: FINISHED_AT },
      })
    ).rejects.toThrow(CONSTRAINT)

    const unchanged = await prisma.humanReview.findUnique({ where: { id: waiting.id } })
    expect(unchanged.status).toBe('COMPLETED')
    expect(unchanged.cancelledAt).toBeNull()
  })
})

export {}

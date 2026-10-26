/**
 * @jest-environment node
 */

/**
 * Deleting an account whose cases have history, against a real Postgres.
 *
 * review_claim_events and case_access_events are append-only and hold Restrict
 * keys on the reviews they describe. deleteAccount used to delete every review
 * outright, which with those tables in place fails -- and takes the whole
 * erasure request with it -- for any member whose case was ever claimed,
 * withdrawn, released or revealed. Only the database can show that the fix
 * holds: that the reviews it can delete are deleted, that the rest are closed
 * and emptied of every word the member or a reviewer wrote, that the history
 * survives, and that the account is still anonymised in the same transaction.
 *
 * No teardown, for the reason review-claim-events.integration.test.ts gives.
 */
export {}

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
const { deleteAccount } = require('@/lib/account-deletion')
const { setGrantedPages } = require('@/lib/admin-pages/grants')
const {
  claimReview,
  completeReview,
  ERASED_SUMMARY,
} = require('@/lib/reviews/transitions')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

const RUN = Date.now()
const DUE_AT = new Date('2026-12-01T00:00:00Z')
const MEMBER_WORDS = 'My husband said he would leave if I told anyone.'

let sequence = 0
let reviewer: string

async function user(label: string, role = 'MEMBER'): Promise<{ id: string; subjectId: string }> {
  sequence += 1
  return prisma.user.create({
    data: {
      email: `account-deletion-${label}-${RUN}-${sequence}@test.invalid`,
      firstName: 'Fixture',
      lastName: 'Person',
      role,
    },
    select: { id: true, subjectId: true },
  })
}

async function memberWithCase(): Promise<{ userId: string; subjectId: string; profileId: string }> {
  const member = await user('member')
  const profile = await prisma.covenantCaseProfile.create({
    data: {
      userId: member.id,
      subjectId: member.subjectId,
      riskLevel: 'high',
      escalationReason: MEMBER_WORDS,
      assessmentData: { presenting: MEMBER_WORDS },
    },
    select: { id: true },
  })
  return { userId: member.id, subjectId: member.subjectId, profileId: profile.id }
}

async function review(profileId: string): Promise<string> {
  const created = await prisma.humanReview.create({
    data: {
      caseProfileId: profileId,
      submittedSummary: MEMBER_WORDS,
      briefText: `Presenting concern: ${MEMBER_WORDS}`,
      dueAt: DUE_AT,
    },
    select: { id: true },
  })
  return created.id
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) {
    throw new Error(`connected to ${rows[0].current_database}, refusing to write`)
  }
  reviewer = (await user('reviewer', 'STAFF')).id
})

afterAll(async () => {
  await prisma.$executeRawUnsafe(
    'DROP TRIGGER IF EXISTS test_injected_deletion_event_failure ON "review_claim_events"'
  )
  await prisma.$executeRawUnsafe('DROP FUNCTION IF EXISTS test_injected_deletion_event_failure()')
  await prisma.$disconnect()
})

describe('deleting an account whose cases have history', () => {
  let member: { userId: string; subjectId: string; profileId: string }
  let untouched: string
  let claimed: string
  let answered: string
  let revealed: string

  beforeAll(async () => {
    member = await memberWithCase()

    untouched = await review(member.profileId)

    claimed = await review(member.profileId)
    expect((await claimReview({ reviewId: claimed, reviewerId: reviewer })).ok).toBe(true)

    answered = await review(member.profileId)
    expect((await claimReview({ reviewId: answered, reviewerId: reviewer })).ok).toBe(true)
    expect(
      (await completeReview({ reviewId: answered, reviewerId: reviewer, feedback: 'We spoke by phone about the threat.' })).ok
    ).toBe(true)

    // A case nobody claimed but whose member was named in a reveal: the
    // pre-existing way a review became undeletable.
    revealed = await review(member.profileId)
    await prisma.caseAccessEvent.create({
      data: {
        reviewId: revealed,
        subjectId: member.subjectId,
        staffUserId: reviewer,
        reason: 'Safeguarding referral to the local authority.',
      },
    })

    await deleteAccount(member.userId)
  })

  it('completes, and anonymises the account', async () => {
    const row = await prisma.user.findUnique({ where: { id: member.userId } })
    expect(row).toMatchObject({ status: 'DELETED', firstName: 'Deleted', isActive: false })
  })

  it('deletes the case nobody ever touched', async () => {
    expect(await prisma.humanReview.findUnique({ where: { id: untouched } })).toBeNull()
  })

  it('withdraws a claimed case, keeps its holder, and records why', async () => {
    const row = await prisma.humanReview.findUnique({ where: { id: claimed } })
    expect(row).toMatchObject({ status: 'CANCELLED', reviewerId: reviewer })
    expect(row.cancelledAt).not.toBeNull()

    const events = await prisma.reviewClaimEvent.findMany({
      where: { reviewId: claimed },
      orderBy: { createdAt: 'asc' },
    })
    expect(events.map((e: { kind: string }) => e.kind)).toEqual(['CLAIM', 'CANCEL'])
    expect(events[1]).toMatchObject({
      actorKind: 'ACCOUNT_DELETION',
      fromStatus: 'CLAIMED',
      staffUserId: null,
      previousHolderId: reviewer,
      reason: null,
      subjectId: member.subjectId,
    })
  })

  it('withdraws a waiting case that was revealed, and keeps the reveal', async () => {
    const row = await prisma.humanReview.findUnique({ where: { id: revealed } })
    expect(row.status).toBe('CANCELLED')
    expect(await prisma.caseAccessEvent.count({ where: { reviewId: revealed } })).toBe(1)
    const event = await prisma.reviewClaimEvent.findFirst({ where: { reviewId: revealed } })
    expect(event).toMatchObject({ actorKind: 'ACCOUNT_DELETION', fromStatus: 'PENDING', previousHolderId: null })
  })

  it('leaves an answered case answered, with no new event', async () => {
    const row = await prisma.humanReview.findUnique({ where: { id: answered } })
    expect(row).toMatchObject({ status: 'COMPLETED', reviewerId: reviewer })
    const kinds = (
      await prisma.reviewClaimEvent.findMany({ where: { reviewId: answered }, orderBy: { createdAt: 'asc' } })
    ).map((e: { kind: string }) => e.kind)
    expect(kinds).toEqual(['CLAIM', 'COMPLETE'])
  })

  it('removes every word the member or a reviewer wrote from the kept cases', async () => {
    const kept = await prisma.humanReview.findMany({
      where: { id: { in: [claimed, answered, revealed] } },
    })
    expect(kept).toHaveLength(3)
    for (const row of kept) {
      expect(row.submittedSummary).toBe(ERASED_SUMMARY)
      expect(row.briefText).toBeNull()
      expect(row.reviewerFeedback).toBeNull()
    }
    expect(JSON.stringify(kept)).not.toContain('husband')
    expect(JSON.stringify(kept)).not.toContain('spoke by phone')
  })

  it('keeps the case profile the kept cases hang off, emptied of anything clinical', async () => {
    const profile = await prisma.covenantCaseProfile.findUnique({ where: { id: member.profileId } })
    expect(profile).toMatchObject({
      status: 'DELETED',
      riskLevel: null,
      escalationReason: null,
      assessmentData: {},
    })
    expect(JSON.stringify(profile)).not.toContain('husband')
  })
})

describe('deleting an account whose cases have no history', () => {
  it('deletes the cases and the case profile, as it always did', async () => {
    const member = await memberWithCase()
    const reviewId = await review(member.profileId)

    await deleteAccount(member.userId)

    expect(await prisma.humanReview.findUnique({ where: { id: reviewId } })).toBeNull()
    expect(await prisma.covenantCaseProfile.findUnique({ where: { id: member.profileId } })).toBeNull()
  })
})

/**
 * The account-deletion withdrawal is held to the same rule as every other
 * move: if its event cannot be written, nothing happens -- including the
 * anonymisation, so the member can simply ask again.
 */
describe('an account deletion whose withdrawal cannot be recorded', () => {
  it('rolls the whole deletion back', async () => {
    const member = await memberWithCase()
    const reviewId = await review(member.profileId)
    expect((await claimReview({ reviewId, reviewerId: reviewer })).ok).toBe(true)
    if (!/^[a-z0-9]+$/.test(reviewId)) throw new Error(`unexpected review id ${reviewId}`)

    await prisma.$executeRawUnsafe(`
      CREATE OR REPLACE FUNCTION test_injected_deletion_event_failure() RETURNS TRIGGER AS $fn$
      BEGIN
        RAISE EXCEPTION 'injected deletion event failure';
      END;
      $fn$ LANGUAGE plpgsql`)
    await prisma.$executeRawUnsafe(`
      CREATE TRIGGER test_injected_deletion_event_failure
        BEFORE INSERT ON "review_claim_events"
        FOR EACH ROW WHEN (NEW."reviewId" = '${reviewId}')
        EXECUTE FUNCTION test_injected_deletion_event_failure()`)
    try {
      await expect(deleteAccount(member.userId)).rejects.toThrow(/injected deletion event failure/)
    } finally {
      await prisma.$executeRawUnsafe(
        'DROP TRIGGER IF EXISTS test_injected_deletion_event_failure ON "review_claim_events"'
      )
    }

    const row = await prisma.humanReview.findUnique({ where: { id: reviewId } })
    expect(row).toMatchObject({ status: 'CLAIMED', reviewerId: reviewer, submittedSummary: MEMBER_WORDS })
    const account = await prisma.user.findUnique({ where: { id: member.userId } })
    expect(account.status).not.toBe('DELETED')
  })
})

/**
 * deleteAccount anonymises the User row instead of deleting it, so the
 * onDelete: Cascade on admin_page_grants never fires. Left alone, a deleted
 * account would keep its standing admin-page grants -- and a grant is access.
 * The history of those grants is a different matter: the events are append-only
 * and name the person only by id, so the anonymised row de-identifies them.
 */
describe('deleting an account that holds admin pages', () => {
  it('withdraws the grants and keeps the record of them', async () => {
    const admin = await user('page-admin', 'ADMIN')
    const holder = await user('page-holder', 'STAFF')
    await setGrantedPages({
      userId: holder.id,
      pageKeys: ['events', 'chatrestore-cases'],
      actorId: admin.id,
    })
    // A second person's grant must not go with it.
    const bystander = await user('page-bystander', 'STAFF')
    await setGrantedPages({ userId: bystander.id, pageKeys: ['events'], actorId: admin.id })

    await deleteAccount(holder.id)

    expect(await prisma.adminPageGrant.count({ where: { userId: holder.id } })).toBe(0)
    expect(await prisma.adminPageGrant.count({ where: { userId: bystander.id } })).toBe(1)
    expect(await prisma.adminPageGrantEvent.count({ where: { userId: holder.id } })).toBe(2)
    expect(await prisma.user.findUnique({ where: { id: holder.id } })).toMatchObject({
      status: 'DELETED',
    })
  })
})

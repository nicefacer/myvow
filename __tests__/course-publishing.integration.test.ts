/**
 * @jest-environment node
 */

/**
 * Publishing, learning and selling a coach course, end to end, against a real
 * Postgres. Stripe is a fake port; everything else is real: releases, the
 * student view, server-side scoring, sealed answers, completion, the sale
 * ledger's CHECKs, the payout claim and refunds.
 *
 * DATABASE_URL is repointed at myvow_test before anything that imports
 * @/lib/prisma is required. Run `npm run test:db:reset` first.
 */
export {}

// Whole-pipeline tests against a real database: well past jest's 5000 ms
// default when the machine is busy.
jest.setTimeout(30_000)

const TEST_DB = 'myvow_test'
function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set; cannot derive the test database URL.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}
process.env.DATABASE_URL = testDatabaseUrl()
process.env.NEXT_PUBLIC_APP_URL = 'https://myvow.test'

jest.mock('next-auth', () => ({ getServerSession: jest.fn() }))
// Delivery is not under test, and the real notify() stalls this test on the
// delivery channels (markSalePaid tells the coach).
jest.mock('@/lib/notifications/notify', () => ({ notify: jest.fn() }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const repo = require('@/lib/course-builder/repository') as typeof import('@/lib/course-builder/repository')
const publishing = require('@/lib/course-builder/publishing') as typeof import('@/lib/course-builder/publishing')
const learning = require('@/lib/course-builder/learning') as typeof import('@/lib/course-builder/learning')
const sales = require('@/lib/course-builder/sales') as typeof import('@/lib/course-builder/sales')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
const MEDIA_THUMB = '9a9a9a9a-2222-4333-8444-555566667777'

async function makeUser(role: 'COACH' | 'MEMBER' | 'ADMIN', tag: string) {
  const u = await prisma.user.create({
    data: { email: `pub-${tag}-${run}@example.test`, firstName: 'First', lastName: tag, role },
    select: { id: true, role: true },
  })
  return { userId: u.id, role: u.role }
}

let n = 0
function fakeStripe(): import('@/lib/course-builder/sales').CourseSalesStripe & { [K in keyof import('@/lib/course-builder/sales').CourseSalesStripe]: jest.Mock } {
  return {
    createCheckoutSession: jest.fn(async () => ({ id: `cs_${run}_${++n}`, url: `https://checkout.stripe.com/c/${n}` })),
    settledProcessorFee: jest.fn(async () => ({ status: 'settled' as const, feeCents: 320, feeCurrency: 'usd', chargeAmountCents: 4900, chargeCurrency: 'usd', feeRef: 'txn' })),
    paymentIntentForSession: jest.fn(async () => ({ paymentIntentId: 'pi', chargeId: 'ch' })),
    createTransfer: jest.fn(async () => ({ id: `tr_${run}_${++n}` })),
    createRefund: jest.fn(async () => ({ id: `re_${run}_${++n}` })),
    reverseTransfer: jest.fn(async () => ({ id: `trr_${run}_${++n}` })),
  } as never
}

/** A complete, ready-to-submit course with a lesson, a quiz and a journal. */
async function buildReadyCourse(coach: { userId: string; role: import('@prisma/client').Role }, priceCents = 0) {
  const c = await repo.createCourse(coach as never, { title: `Rebuilding Trust ${run}` })
  const thumb = await prisma.mediaObject.create({
    data: { ownerUserId: coach.userId, purpose: 'course-image', scopeId: c.id, key: `thumbnails/${c.id}/${MEDIA_THUMB}-${run}.png`, contentType: 'image/png', sizeBytes: 10, originalName: 't.png', status: 'READY' },
  })
  let v = (await repo.updateCourse(coach as never, c.id, {
    expectedVersion: 1,
    description: 'A course that walks couples through rebuilding trust, one practical week at a time, rooted in grace.',
    learningOutcomes: ['Name what broke trust'],
    thumbnailMediaId: thumb.id,
    priceCents,
  })).version
  const s = await repo.createSection(coach as never, c.id, { expectedVersion: v, title: 'Foundations' })
  const l = await repo.createLesson(coach as never, c.id, { expectedVersion: s.version, sectionId: s.section.id, title: 'Why trust breaks', lessonType: 'STANDARD' })
  const lesson = await repo.createActivity(coach as never, c.id, { expectedVersion: l.version, lessonId: l.lesson.id, type: 'LESSON' })
  v = (await repo.updateActivity(coach as never, c.id, lesson.activity.id, {
    expectedVersion: lesson.version,
    content: {
      body: {
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'Trust grows through kept promises.' }] },
          { type: 'counsellingNote', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'COACH-ONLY NOTE' }] }] },
        ],
      },
    },
  })).version
  const quiz = await repo.createActivity(coach as never, c.id, { expectedVersion: v, lessonId: l.lesson.id, type: 'QUIZ' })
  v = (await repo.updateActivity(coach as never, c.id, quiz.activity.id, {
    expectedVersion: quiz.version,
    content: { passMarkPct: 100, questions: [{ id: 'q1', kind: 'TRUE_FALSE', prompt: 'Trust is rebuilt slowly.', correct: [0], explanation: 'SECRET-EXPLANATION' }] },
  })).version
  const journal = await repo.createActivity(coach as never, c.id, { expectedVersion: v, lessonId: l.lesson.id, type: 'JOURNAL' })
  v = (await repo.updateActivity(coach as never, c.id, journal.activity.id, {
    expectedVersion: journal.version,
    content: { prompts: [{ id: 'p1', text: 'What are you grateful for?' }] },
  })).version
  return { courseId: c.id, lessonActivityId: lesson.activity.id, quizId: quiz.activity.id, journalId: journal.activity.id }
}

afterAll(async () => {
  await prisma.$disconnect()
})

describe('publishing, learning and selling', () => {
  it('runs the whole pipeline for a free course', async () => {
    const coach = await makeCoach()
    const admin = await makeUser('ADMIN', 'admin')
    const member = await makeUser('MEMBER', 'member')
    const course = await buildReadyCourse(coach)

    // Not live yet: nobody can enrol, nothing is listed.
    await expect(learning.enroll(member, course.courseId, async () => fakeStripe())).rejects.toMatchObject({ status: 404 })

    // Only admins decide.
    await publishing.submitForReview(coach, course.courseId)
    await expect(publishing.approveCourse(coach, course.courseId)).rejects.toMatchObject({ status: 403 })
    // Locked while in review; the AI validation job was queued.
    await expect(repo.createSection(coach, course.courseId, { expectedVersion: 99, title: 'x' })).rejects.toMatchObject({ status: 409 })
    expect(await prisma.coachCourseAiJob.count({ where: { courseId: course.courseId, kind: 'REVIEW', status: 'QUEUED' } })).toBe(1)

    await publishing.requestChanges(admin, course.courseId, 'Please add a sentence about safety resources.')
    const sentBack = await prisma.coachCourse.findUniqueOrThrow({ where: { id: course.courseId } })
    expect(sentBack).toMatchObject({ status: 'CHANGES_REQUESTED', reviewNote: 'Please add a sentence about safety resources.' })

    await publishing.submitForReview(coach, course.courseId)
    await expect(publishing.approveCourse(admin, course.courseId)).resolves.toEqual({ status: 'PUBLISHED', releaseNumber: 1 })

    // Listed (new courses default to listed), and enrolment is immediate for a free course.
    expect((await learning.listPublicCourses({ coachUserId: coach.userId })).map((c) => c.id)).toContain(course.courseId)
    await prisma.coachCourse.update({ where: { id: course.courseId }, data: { visibility: 'UNLISTED' } })
    expect((await learning.listPublicCourses({ coachUserId: coach.userId })).map((c) => c.id)).not.toContain(course.courseId)
    await expect(learning.enroll(coach, course.courseId, async () => fakeStripe())).rejects.toMatchObject({ status: 400 })
    await expect(learning.enroll(member, course.courseId, async () => fakeStripe())).resolves.toEqual({ status: 'ACTIVE', courseId: course.courseId })

    // The student's copy has no answer keys and no facilitator notes.
    const view = await learning.studentCourse(member.userId, course.courseId)
    const serialised = JSON.stringify(view)
    expect(serialised).not.toContain('COACH-ONLY NOTE')
    expect(serialised).not.toContain('SECRET-EXPLANATION')
    expect(serialised).not.toContain('"correct"')

    // Scored on the server; the solution is revealed only in the result.
    const wrong = await learning.submitQuiz(member.userId, course.courseId, course.quizId, { q1: { selected: [1] } })
    expect(wrong).toMatchObject({ percent: 0, passed: false, courseComplete: false })
    expect(wrong.solutions.q1.explanation).toBe('SECRET-EXPLANATION')
    await learning.completeActivity(member.userId, course.courseId, course.lessonActivityId)
    await learning.saveWrittenAnswers(member.userId, course.courseId, course.journalId, { text: { p1: 'My family' }, ratings: {}, checks: {} }, { complete: true })
    // Not complete until the quiz is passed.
    expect((await prisma.coachCourseEnrollment.findFirstOrThrow({ where: { courseId: course.courseId, userId: member.userId } })).completedAt).toBeNull()
    const right = await learning.submitQuiz(member.userId, course.courseId, course.quizId, { q1: { selected: [0] } })
    expect(right).toMatchObject({ percent: 100, passed: true, courseComplete: true })
    // A worse later attempt does not lower the best score.
    await learning.submitQuiz(member.userId, course.courseId, course.quizId, { q1: { selected: [1] } })
    const progress = await prisma.coachCourseProgress.findFirstOrThrow({ where: { activityId: course.quizId } })
    expect(progress).toMatchObject({ scorePct: 100, passed: true })

    // Journal answers are sealed at rest, returned to the student, never to the coach.
    const row = await prisma.coachCourseResponse.findFirstOrThrow({ where: { activityId: course.journalId } })
    expect(Buffer.from(row.encryptedAnswers).toString('utf8')).not.toContain('My family')
    expect(row.sharedWithCoach).toBe(false)
    expect((await learning.studentCourse(member.userId, course.courseId)).responses[course.journalId]).toMatchObject({ text: { p1: 'My family' } })
    const students = await learning.courseStudents(coach, course.courseId)
    expect(students.students[0]).toMatchObject({ name: 'First member', progressPct: 100, assignments: [] })
    expect(JSON.stringify(students)).not.toContain('My family')

    // Editing a published course keeps students on the live release until the next approval.
    await publishing.startEditing(coach, course.courseId)
    const t = await repo.getCourseTree(coach, course.courseId)
    await repo.updateActivity(coach, course.courseId, course.lessonActivityId, {
      expectedVersion: t.version,
      content: { body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Version two wording.' }] }] } },
    })
    expect(JSON.stringify(await learning.studentCourse(member.userId, course.courseId))).not.toContain('Version two wording.')
    await publishing.submitForReview(coach, course.courseId)
    await expect(publishing.approveCourse(admin, course.courseId)).resolves.toMatchObject({ releaseNumber: 2 })
    const v2 = await learning.studentCourse(member.userId, course.courseId)
    expect(JSON.stringify(v2)).toContain('Version two wording.')
    // Progress carried over: activity ids are stable across releases.
    expect(v2.progress[course.quizId]).toMatchObject({ passed: true })

    // Unpublish: off the marketplace, the student keeps access.
    await publishing.unpublish(coach, course.courseId)
    expect(await learning.publicCourseBySlug((await prisma.coachCourse.findUniqueOrThrow({ where: { id: course.courseId } })).slug)).toBeNull()
    await expect(learning.studentCourse(member.userId, course.courseId)).resolves.toBeDefined()
    // A course with enrolments cannot be deleted.
    await expect(repo.deleteCourse(coach, course.courseId)).rejects.toMatchObject({ status: 409 })
  })

  it('sells a paid course: checkout, webhook, wallet credit, refund', async () => {
    const coach = await makeCoach()
    const admin = await makeUser('ADMIN', 'admin2')
    const buyer = await makeUser('MEMBER', 'buyer')
    const course = await buildReadyCourse(coach, 4900)
    await publishing.submitForReview(coach, course.courseId)
    await publishing.approveCourse(admin, course.courseId)

    const stripe = fakeStripe()
    const res = await learning.enroll(buyer, course.courseId, async () => stripe)
    expect(res.status).toBe('CHECKOUT')
    const sale = await prisma.coachCourseSale.findFirstOrThrow({ where: { courseId: course.courseId } })
    expect(sale).toMatchObject({ status: 'PENDING', grossCents: 4900, platformFeeBps: 1700, platformTakeCents: 833 })
    await expect(learning.studentCourse(buyer.userId, course.courseId)).rejects.toMatchObject({ status: 404 })

    const session = { id: sale.stripeCheckoutSessionId as string, metadata: { saleId: sale.id }, amount_total: 4900, currency: 'usd', payment_status: 'paid' as const, payment_intent: `pi_${run}` }
    await expect(sales.markSalePaid(session as never)).resolves.toEqual({ updated: true })
    await expect(sales.markSalePaid(session as never)).resolves.toEqual({ updated: false })
    await expect(learning.studentCourse(buyer.userId, course.courseId)).resolves.toBeDefined()

    // A new sale carries no hold: the clearing period lives on the wallet entry.
    expect((await prisma.coachCourseSale.findUniqueOrThrow({ where: { id: sale.id } })).transferAfter).toBeNull()
    // Settled at a fixed instant: gross 4900 - take 833 - fee 320 = 3747 to the coach.
    const credited = new Date('2026-01-01T00:00:00Z')
    await expect(sales.settleCourseSale(sale.id, credited, stripe)).resolves.toBeUndefined()
    const paid = await prisma.coachCourseSale.findUniqueOrThrow({ where: { id: sale.id } })
    expect(paid).toMatchObject({ status: 'TRANSFERRED', processorFeeCents: 320, coachPayoutCents: 3747 })
    // Released into the coach's wallet, never straight to a bank (owner
    // decision 2026-10-14).
    expect(stripe.createTransfer).not.toHaveBeenCalled()
    const walletEntries = () => prisma.shopSellerLedgerEntry.findMany({ where: { sourceRef: `course-sale:${sale.id}` }, orderBy: { createdAt: 'asc' } })
    expect((await walletEntries()).map((e) => [e.sellerUserId, e.kind, e.amountCents])).toEqual([[coach.userId, 'COURSE_EARNING', 3747]])
    // A second settlement credits nothing more.
    await sales.settleCourseSale(sale.id, credited, stripe)
    expect(await walletEntries()).toHaveLength(1)

    // Revenue shows on the coach's students page.
    const view = await learning.courseStudents(coach, course.courseId)
    expect(view.revenue).toEqual([expect.objectContaining({ status: 'TRANSFERRED', grossCents: 4900, coachPayoutCents: 3747 })])

    await sales.refundSale(admin, sale.id, stripe)
    expect(stripe.reverseTransfer).not.toHaveBeenCalled()
    expect((await walletEntries()).map((e) => [e.kind, e.amountCents])).toEqual([['COURSE_EARNING', 3747], ['EARNING_REVERSAL', -3747]])
    await expect(learning.studentCourse(buyer.userId, course.courseId)).rejects.toMatchObject({ status: 404 })
    expect((await prisma.coachCourseSale.findUniqueOrThrow({ where: { id: sale.id } })).status).toBe('REFUNDED')
  })

  it('will not submit an incomplete course, or a paid one from a coach who is not approved', async () => {
    const coach = await makeUser('COACH', 'unpaid-coach')
    const empty = await repo.createCourse(coach, { title: 'Empty course' })
    await expect(publishing.submitForReview(coach, empty.id)).rejects.toMatchObject({ status: 400 })
    const paid = await buildReadyCourse(coach, 1000)
    await expect(publishing.submitForReview(coach, paid.courseId)).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/approved/) })
  })

  it('enforces the sale ledger invariants in the database', async () => {
    const coach = await makeCoach()
    const admin = await makeUser('ADMIN', 'admin3')
    const buyer = await makeUser('MEMBER', 'buyer3')
    const course = await buildReadyCourse(coach, 2000)
    await publishing.submitForReview(coach, course.courseId)
    await publishing.approveCourse(admin, course.courseId)
    await learning.enroll(buyer, course.courseId, async () => fakeStripe())
    const sale = await prisma.coachCourseSale.findFirstOrThrow({ where: { courseId: course.courseId } })
    await expect(prisma.coachCourseSale.update({ where: { id: sale.id }, data: { platformTakeCents: 5000 } })).rejects.toThrow()
    await expect(prisma.coachCourseSale.update({ where: { id: sale.id }, data: { stripeTransferId: 'tr_x' } })).rejects.toThrow()
  })

  async function makeCoach() {
    const coach = await makeUser('COACH', `coach-${Math.random().toString(36).slice(2, 8)}`)
    await prisma.counselor.create({
      data: {
        providerType: 'PASTORAL_COACH',
        userId: coach.userId,
        firstName: 'Coach',
        lastName: 'Payable',
        emailAddress: `counselor-${coach.userId}@example.test`,
        hourlyRateCents: 10000,
        isApproved: true,
        payoutsEnabled: true,
        stripeConnectAccountId: `acct_${coach.userId}`,
      },
    })
    return coach
  }
})

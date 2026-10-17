/**
 * @jest-environment node
 */

/**
 * myCoaches / assertHasCoach against a real Postgres: a coach qualifies via a
 * PAID booking, a counseling session, or an ACTIVE course enrolment; a coach
 * reached twice appears once; pending/unpaid does not qualify.
 *
 * Run `npm run test:db:reset` first.
 */
export {}

import crypto from 'crypto'

const TEST_DB = 'myvow_test'
function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set; cannot derive the test database URL.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}
process.env.DATABASE_URL = testDatabaseUrl()

const getServerSession = jest.fn()
jest.mock('next-auth', () => ({ getServerSession: (...a: unknown[]) => getServerSession(...a) }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const mc = require('@/lib/coach/my-coaches') as typeof import('@/lib/coach/my-coaches')
const hubLib = require('@/lib/coach/student-hub') as typeof import('@/lib/coach/student-hub')
const route = require('@/app/api/client/my-coaches/route') as typeof import('@/app/api/client/my-coaches/route')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
const RUN = Date.now() % 900000
let n = 0

async function makeClient() {
  n += 1
  return prisma.user.create({
    data: { email: `mc-client-${n}-${run}@example.test`, firstName: 'Cl', lastName: `${n}`, role: 'MEMBER' },
    select: { id: true, subjectId: true },
  })
}

async function makeCoach(tag: string) {
  n += 1
  const user = await prisma.user.create({
    data: { email: `mc-coach-${tag}-${n}-${run}@example.test`, firstName: 'Co', lastName: tag, role: 'COACH' },
    select: { id: true },
  })
  const counselor = await prisma.counselor.create({
    data: {
      providerType: 'PASTORAL_COACH',
      firstName: 'Co',
      lastName: tag,
      emailAddress: `mc-cn-${tag}-${n}-${run}@example.test`,
      hourlyRateCents: 10000,
      isApproved: true,
      payoutsEnabled: true,
    },
    select: { id: true },
  })
  const profile = await prisma.coachProfile.create({
    data: {
      userId: user.id,
      counselorId: counselor.id,
      handle: `mc-${tag}-${n}-${run}`,
      displayName: `Coach ${tag}`,
      title: 'T',
      about: 'a',
    },
    select: { id: true, handle: true },
  })
  const service = await prisma.coachService.create({
    data: { profileId: profile.id, title: 'Session' },
    select: { id: true },
  })
  return { userId: user.id, counselorId: counselor.id, profileId: profile.id, handle: profile.handle, serviceId: service.id }
}

type Coach = Awaited<ReturnType<typeof makeCoach>>

type EscrowSt = 'HELD' | 'PENDING_PAYMENT' | 'REFUNDED' | 'CHARGED_BACK'

async function pay(client: { subjectId: string }, coach: Coach, status: EscrowSt) {
  n += 1
  await prisma.escrowTransaction.create({
    data: {
      subjectId: client.subjectId,
      counselorId: coach.counselorId,
      serviceId: coach.serviceId,
      sourceCurrency: 'USD',
      targetCurrency: 'USD',
      grossAmountSourceCents: 10000,
      grossAmountTargetCents: 10000,
      platformFeeBps: 1700,
      platformTakeCents: 1700,
      counselorPayoutCents: 8300,
      gatewayPaymentRef: `mc-pay-${n}-${run}`,
      status,
    },
  })
}

async function session(client: { subjectId: string }, coach: Coach, status: 'ACTIVE' | 'CLOSED' = 'ACTIVE') {
  n += 1
  const body = `mc disclosure ${run}-${n}`
  const hash = crypto.createHash('sha256').update(body).digest('hex')
  const disclosure = await prisma.disclosureDocument.create({
    data: {
      providerType: 'PASTORAL_COACH',
      version: RUN + 1000 + n,
      title: 'Test disclosure',
      bodyMarkdown: body,
      contentHash: hash,
      effectiveFrom: new Date('2026-01-01T00:00:00Z'),
    },
    select: { id: true },
  })
  const consent = await prisma.engagementConsent.create({
    data: {
      subjectId: client.subjectId,
      counselorId: coach.counselorId,
      disclosureDocumentId: disclosure.id,
      disclosureContentHash: hash,
      providerTypeAtConsent: 'PASTORAL_COACH',
    },
    select: { id: true },
  })
  await prisma.counselingSession.create({
    data: {
      subjectId: client.subjectId,
      counselorId: coach.counselorId,
      providerTypeAtMatch: 'PASTORAL_COACH',
      consentId: consent.id,
      status,
      closedAt: status === 'CLOSED' ? new Date() : null,
    },
  })
}

async function enrol(
  clientId: string,
  coach: Coach,
  status: 'ACTIVE' | 'PENDING_PAYMENT' | 'REVOKED' | 'REFUNDED' = 'ACTIVE'
) {
  n += 1
  const course = await prisma.coachCourse.create({
    data: { ownerUserId: coach.userId, slug: `mc-course-${n}-${run}`, title: 'Course' },
    select: { id: true },
  })
  await prisma.coachCourseEnrollment.create({
    data: { courseId: course.id, userId: clientId, status, enrolledAt: new Date() },
  })
}

async function buyPackage(
  client: { subjectId: string },
  coach: Coach,
  status: 'ACTIVE' | 'PENDING_PAYMENT'
) {
  n += 1
  await prisma.packagePurchase.create({
    data: {
      subjectId: client.subjectId,
      counselorId: coach.counselorId,
      serviceId: coach.serviceId,
      sessionCount: 4,
      totalCents: 40000,
      currency: 'USD',
      gatewayPaymentRef: `mc-pkg-${n}-${run}`,
      status,
    },
  })
}

describe('myCoaches', () => {
  it('a paid booking qualifies the coach', async () => {
    const c = await makeClient()
    const a = await makeCoach('A')
    await pay(c, a, 'HELD')
    const list = await mc.myCoaches(c.id)
    expect(list.map((x) => x.coachProfileId)).toEqual([a.profileId])
    expect(list[0]).toMatchObject({ handle: a.handle, displayName: 'Coach A' })
  })

  it('a course enrolment qualifies the coach', async () => {
    const c = await makeClient()
    const b = await makeCoach('B')
    await enrol(c.id, b)
    expect((await mc.myCoaches(c.id)).map((x) => x.coachProfileId)).toEqual([b.profileId])
  })

  it('a counseling session qualifies the coach', async () => {
    const c = await makeClient()
    const k = await makeCoach('C')
    await session(c, k)
    expect((await mc.myCoaches(c.id)).map((x) => x.coachProfileId)).toEqual([k.profileId])
  })

  it('a coach reached by two paths appears once', async () => {
    const c = await makeClient()
    const a = await makeCoach('D')
    await pay(c, a, 'HELD')
    await enrol(c.id, a)
    expect(await mc.myCoaches(c.id)).toHaveLength(1)
  })

  it('a client with no engagement gets []', async () => {
    const c = await makeClient()
    await makeCoach('E')
    expect(await mc.myCoaches(c.id)).toEqual([])
  })

  it('an unpaid/pending purchase or enrolment does not qualify', async () => {
    const c = await makeClient()
    const a = await makeCoach('F')
    const b = await makeCoach('G')
    await pay(c, a, 'PENDING_PAYMENT')
    await enrol(c.id, b, 'PENDING_PAYMENT')
    expect(await mc.myCoaches(c.id)).toEqual([])
  })

  it('refunded or charged-back escrows do not qualify', async () => {
    const c = await makeClient()
    const a = await makeCoach('L')
    const b = await makeCoach('M')
    await pay(c, a, 'REFUNDED')
    await pay(c, b, 'CHARGED_BACK')
    expect(await mc.myCoaches(c.id)).toEqual([])
  })

  it('revoked or refunded enrolments do not qualify', async () => {
    const c = await makeClient()
    const a = await makeCoach('N')
    const b = await makeCoach('O')
    await enrol(c.id, a, 'REVOKED')
    await enrol(c.id, b, 'REFUNDED')
    expect(await mc.myCoaches(c.id)).toEqual([])
  })

  it('an ACTIVE paid package qualifies; a PENDING_PAYMENT one does not', async () => {
    const c = await makeClient()
    const a = await makeCoach('P')
    const b = await makeCoach('Q')
    await buyPackage(c, a, 'ACTIVE')
    await buyPackage(c, b, 'PENDING_PAYMENT')
    expect((await mc.myCoaches(c.id)).map((x) => x.coachProfileId)).toEqual([a.profileId])
  })

  it('a CLOSED counseling session qualifies the coach', async () => {
    const c = await makeClient()
    const k = await makeCoach('R')
    await session(c, k, 'CLOSED')
    expect((await mc.myCoaches(c.id)).map((x) => x.coachProfileId)).toEqual([k.profileId])
  })

  it("another client's payment does not leak", async () => {
    const c1 = await makeClient()
    const c2 = await makeClient()
    const a = await makeCoach('H')
    await pay(c1, a, 'HELD')
    expect(await mc.myCoaches(c2.id)).toEqual([])
  })
})

describe('assertHasCoach', () => {
  it('resolves an engaged coach by handle or id and 404s otherwise', async () => {
    const c = await makeClient()
    const a = await makeCoach('I')
    const other = await makeCoach('J')
    await pay(c, a, 'HELD')
    await expect(mc.assertHasCoach(c.id, a.handle)).resolves.toMatchObject({ coachProfileId: a.profileId })
    await expect(mc.assertHasCoach(c.id, a.profileId)).resolves.toMatchObject({ handle: a.handle })
    await expect(mc.assertHasCoach(c.id, other.handle)).rejects.toMatchObject({ status: 404 })
    await expect(mc.assertHasCoach(c.id, other.profileId)).rejects.toMatchObject({ status: 404 })
    await expect(mc.assertHasCoach(c.id, 'nope')).rejects.toMatchObject({ status: 404 })
  })
})

describe('GET /api/client/my-coaches', () => {
  it('401 without a session, list with one', async () => {
    getServerSession.mockResolvedValue(null)
    expect((await route.GET()).status).toBe(401)
    const c = await makeClient()
    const a = await makeCoach('K')
    await pay(c, a, 'HELD')
    getServerSession.mockResolvedValue({ user: { id: c.id } })
    const res = await route.GET()
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.coaches.map((x: { coachProfileId: string }) => x.coachProfileId)).toEqual([a.profileId])
  })
})

describe('coachStudentHub (Slice 19 Task 3)', () => {
  async function addForum(coach: Coach, memberId?: string, status: 'ACTIVE' | 'BANNED' = 'ACTIVE') {
    const forum = await prisma.coachForum.create({
      data: { profileId: coach.profileId, name: `Forum ${coach.handle}` },
      select: { id: true },
    })
    if (memberId) {
      await prisma.coachForumMember.create({ data: { forumId: forum.id, userId: memberId, status } })
    }
    return forum.id
  }

  it("returns only this coach's enrolled courses, the forum and the session count", async () => {
    const c = await makeClient()
    const a = await makeCoach('HA')
    const b = await makeCoach('HB')
    await enrol(c.id, a)
    await enrol(c.id, b) // other coach: must not appear under A
    await session(c, a)
    const forumId = await addForum(a, c.id)

    const hub = await hubLib.coachStudentHub(c.id, a.profileId)
    expect(hub).not.toBeNull()
    expect(hub!.coachUserId).toBe(a.userId)
    expect(hub!.counselorId).toBe(a.counselorId)
    expect(hub!.sessionCount).toBe(1)
    expect(hub!.courses).toHaveLength(1)
    expect(hub!.forum).toEqual({ id: forumId, name: `Forum ${a.handle}`, isMember: true })

    const other = await hubLib.coachStudentHub(c.id, b.profileId)
    expect(other!.courses).toHaveLength(1)
    expect(other!.courses[0].courseId).not.toBe(hub!.courses[0].courseId)
    expect(other!.sessionCount).toBe(0)
    expect(other!.forum).toBeNull()
  })

  it('does not list non-ACTIVE enrolments, banned forum membership, or other clients data', async () => {
    const c = await makeClient()
    const d = await makeClient()
    const a = await makeCoach('HC')
    await enrol(c.id, a, 'REVOKED')
    await enrol(d.id, a)
    await session(d, a)
    await addForum(a, c.id, 'BANNED')

    const hub = await hubLib.coachStudentHub(c.id, a.profileId)
    expect(hub!.courses).toEqual([])
    expect(hub!.sessionCount).toBe(0)
    expect(hub!.forum).toMatchObject({ isMember: false })
  })

  it('gate: a client with no engagement to the coach is refused (404) before the hub loads', async () => {
    const c = await makeClient()
    const engaged = await makeCoach('HD')
    const stranger = await makeCoach('HE')
    await pay(c, engaged, 'HELD')
    await expect(mc.assertHasCoach(c.id, engaged.handle)).resolves.toMatchObject({
      coachProfileId: engaged.profileId,
    })
    await expect(mc.assertHasCoach(c.id, stranger.handle)).rejects.toMatchObject({ status: 404 })
    await expect(mc.assertHasCoach(c.id, stranger.profileId)).rejects.toMatchObject({ status: 404 })
  })

  it('returns null for an unknown coach profile', async () => {
    const c = await makeClient()
    expect(await hubLib.coachStudentHub(c.id, '00000000-0000-0000-0000-000000000000')).toBeNull()
  })
})

// Releases this file's Prisma pool, as the other integration suites do. Suites
// share one worker, so a pool left open here stays open for the rest of the
// run; eighteen such files peaked at 108 connections against Postgres's
// default max_connections of 100, which is why suites failed intermittently
// with "too many clients already" and the failing set moved between runs.
afterAll(async () => {
  await prisma.$disconnect()
})

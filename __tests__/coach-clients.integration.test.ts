/**
 * @jest-environment node
 */

/**
 * coachClients (the inverse of myCoaches) against a real Postgres: a client
 * qualifies via a PAID booking, an ACTIVE/FULLY_DRAWN package, a counseling
 * session, or an ACTIVE course enrolment; a client reached twice appears once;
 * unpaid/refunded/revoked engagements and strangers do not qualify.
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

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const cl = require('@/lib/coach/clients') as typeof import('@/lib/coach/clients')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
const RUN = (Date.now() % 900000) + 50000
let n = 0

async function makeClient() {
  n += 1
  return prisma.user.create({
    data: { email: `cc-client-${n}-${run}@example.test`, firstName: 'Cl', lastName: `${n}`, role: 'MEMBER' },
    select: { id: true, subjectId: true },
  })
}

async function makeCoach(tag: string) {
  n += 1
  const user = await prisma.user.create({
    data: { email: `cc-coach-${tag}-${n}-${run}@example.test`, firstName: 'Co', lastName: tag, role: 'COACH' },
    select: { id: true },
  })
  const counselor = await prisma.counselor.create({
    data: {
      providerType: 'PASTORAL_COACH',
      firstName: 'Co',
      lastName: tag,
      emailAddress: `cc-cn-${tag}-${n}-${run}@example.test`,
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
      handle: `cc-${tag}-${n}-${run}`,
      displayName: `Coach ${tag}`,
      title: 'T',
      about: 'a',
    },
    select: { id: true },
  })
  const service = await prisma.coachService.create({
    data: { profileId: profile.id, title: 'Session' },
    select: { id: true },
  })
  return { userId: user.id, counselorId: counselor.id, profileId: profile.id, serviceId: service.id }
}

type Coach = Awaited<ReturnType<typeof makeCoach>>
type Client = { id: string; subjectId: string }

type EscrowSt = 'HELD' | 'RELEASED' | 'PENDING_PAYMENT' | 'REFUNDED' | 'CHARGED_BACK'

async function pay(client: Client, coach: Coach, status: EscrowSt) {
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
      gatewayPaymentRef: `cc-pay-${n}-${run}`,
      status,
    },
  })
}

async function session(client: Client, coach: Coach, status: 'ACTIVE' | 'CLOSED' = 'ACTIVE') {
  n += 1
  const body = `cc disclosure ${run}-${n}`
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
    data: { ownerUserId: coach.userId, slug: `cc-course-${n}-${run}`, title: 'Course' },
    select: { id: true },
  })
  await prisma.coachCourseEnrollment.create({
    data: { courseId: course.id, userId: clientId, status, enrolledAt: new Date() },
  })
}

async function buyPackage(client: Client, coach: Coach, status: 'ACTIVE' | 'FULLY_DRAWN' | 'PENDING_PAYMENT') {
  n += 1
  await prisma.packagePurchase.create({
    data: {
      subjectId: client.subjectId,
      counselorId: coach.counselorId,
      serviceId: coach.serviceId,
      sessionCount: 4,
      totalCents: 40000,
      currency: 'USD',
      gatewayPaymentRef: `cc-pkg-${n}-${run}`,
      status,
    },
  })
}

const ids = (l: { userId: string }[]) => l.map((x) => x.userId).sort()

describe('coachClients', () => {
  it('a paid escrow booking qualifies the client', async () => {
    const c = await makeClient()
    const a = await makeCoach('A')
    await pay(c, a, 'HELD')
    expect(await cl.coachClients(a.userId)).toEqual([{ userId: c.id, displayName: 'Member' }])
  })

  it('an ACTIVE package qualifies the client', async () => {
    const c = await makeClient()
    const a = await makeCoach('B')
    await buyPackage(c, a, 'ACTIVE')
    expect(ids(await cl.coachClients(a.userId))).toEqual([c.id])
  })

  it('a FULLY_DRAWN package still qualifies the client', async () => {
    const c = await makeClient()
    const a = await makeCoach('B2')
    await buyPackage(c, a, 'FULLY_DRAWN')
    expect(ids(await cl.coachClients(a.userId))).toEqual([c.id])
  })

  it('an ACTIVE course enrolment qualifies the client', async () => {
    const c = await makeClient()
    const a = await makeCoach('C')
    await enrol(c.id, a)
    expect(ids(await cl.coachClients(a.userId))).toEqual([c.id])
  })

  it('an ACTIVE counseling session qualifies the client', async () => {
    const c = await makeClient()
    const a = await makeCoach('D')
    await session(c, a, 'ACTIVE')
    expect(ids(await cl.coachClients(a.userId))).toEqual([c.id])
  })

  it('a CLOSED session qualifies the client', async () => {
    const c = await makeClient()
    const a = await makeCoach('E')
    await session(c, a, 'CLOSED')
    expect(ids(await cl.coachClients(a.userId))).toEqual([c.id])
  })

  it('a non-engaged user and another coach client are excluded', async () => {
    const mine = await makeClient()
    const theirs = await makeClient()
    await makeClient() // stranger, no engagement
    const a = await makeCoach('F')
    const b = await makeCoach('G')
    await pay(mine, a, 'RELEASED')
    await pay(theirs, b, 'HELD')
    expect(ids(await cl.coachClients(a.userId))).toEqual([mine.id])
    expect(ids(await cl.coachClients(b.userId))).toEqual([theirs.id])
  })

  it('a client reached by several paths appears once', async () => {
    const c = await makeClient()
    const a = await makeCoach('H')
    await pay(c, a, 'HELD')
    await buyPackage(c, a, 'ACTIVE')
    await session(c, a)
    await enrol(c.id, a)
    const list = await cl.coachClients(a.userId)
    expect(list).toHaveLength(1)
    expect(list[0].userId).toBe(c.id)
  })

  it('unpaid, refunded and revoked engagements do not qualify', async () => {
    const a = await makeCoach('I')
    const p = await makeClient()
    const r = await makeClient()
    const cb = await makeClient()
    const pk = await makeClient()
    const rev = await makeClient()
    const ref = await makeClient()
    const pend = await makeClient()
    await pay(p, a, 'PENDING_PAYMENT')
    await pay(r, a, 'REFUNDED')
    await pay(cb, a, 'CHARGED_BACK')
    await buyPackage(pk, a, 'PENDING_PAYMENT')
    await enrol(rev.id, a, 'REVOKED')
    await enrol(ref.id, a, 'REFUNDED')
    await enrol(pend.id, a, 'PENDING_PAYMENT')
    expect(await cl.coachClients(a.userId)).toEqual([])
  })

  it('returns only the public pen name, never the real name', async () => {
    const c = await makeClient()
    await prisma.user.update({ where: { id: c.id }, data: { displayName: 'Pen Name' } })
    const a = await makeCoach('J')
    await pay(c, a, 'HELD')
    const [ref] = await cl.coachClients(a.userId)
    expect(ref).toEqual({ userId: c.id, displayName: 'Pen Name' })
  })

  it('a user with no coach profile has no clients', async () => {
    const c = await makeClient()
    expect(await cl.coachClients(c.id)).toEqual([])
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

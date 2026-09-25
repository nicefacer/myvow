/**
 * @jest-environment node
 *
 * Case handoff between counselors, against the real test database.
 *
 * The property that matters most is the one the consent architecture demands:
 * a handoff records a PROPOSAL and never moves the session's counselorId, so a
 * client's consent-for-A can never be silently attached to counselor B. The
 * tests assert the session's counselor is unchanged after propose AND after the
 * client accepts, alongside the ownership, approval, provider-type and
 * self-handoff guards.
 */
export {}

const TEST_DB = 'myvow_test'
function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}
process.env.DATABASE_URL = testDatabaseUrl()

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const crypto = require('crypto')
const { proposeHandoff, respondToHandoff, cancelHandoff } = require('@/lib/counselor/case-handoff')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()
const RUN = Date.now()

const counselorIds: string[] = []
const userIds: string[] = []
const sessionIds: string[] = []
const consentIds: string[] = []
const disclosureIds: string[] = []
const subjectIds: string[] = []

async function makeCounselor(label: string, providerType = 'CLINICAL_THERAPIST', isApproved = true): Promise<string> {
  const c = await prisma.counselor.create({
    data: {
      providerType,
      firstName: 'C',
      lastName: label,
      emailAddress: `handoff-c-${label}-${RUN}@test.invalid`,
      hourlyRateCents: 10000,
      isApproved,
    },
    select: { id: true },
  })
  counselorIds.push(c.id)
  return c.id
}

async function makeClient(): Promise<{ userId: string; subjectId: string }> {
  const u = await prisma.user.create({
    data: { email: `handoff-client-${RUN}-${userIds.length}@test.invalid`, firstName: 'Cl', lastName: 'Ient' },
    select: { id: true, subjectId: true },
  })
  userIds.push(u.id)
  subjectIds.push(u.subjectId)
  return { userId: u.id, subjectId: u.subjectId }
}

/** A session held by `counselorId` for `subjectId`, with its own consent+disclosure. */
async function makeSession(subjectId: string, counselorId: string, providerType = 'CLINICAL_THERAPIST'): Promise<string> {
  const body = `disclosure ${RUN}-${disclosureIds.length}`
  const disclosure = await prisma.disclosureDocument.create({
    data: {
      providerType,
      version: (RUN % 900000) + 1000 + disclosureIds.length,
      title: 'Test disclosure',
      bodyMarkdown: body,
      contentHash: crypto.createHash('sha256').update(body).digest('hex'),
      effectiveFrom: new Date('2026-01-01T00:00:00Z'),
    },
    select: { id: true },
  })
  disclosureIds.push(disclosure.id)

  const consent = await prisma.engagementConsent.create({
    data: {
      subjectId,
      counselorId,
      disclosureDocumentId: disclosure.id,
      disclosureContentHash: crypto.createHash('sha256').update(body).digest('hex'),
      providerTypeAtConsent: providerType,
    },
    select: { id: true },
  })
  consentIds.push(consent.id)

  const session = await prisma.counselingSession.create({
    data: { subjectId, counselorId, providerTypeAtMatch: providerType, consentId: consent.id },
    select: { id: true },
  })
  sessionIds.push(session.id)
  return session.id
}

afterAll(async () => {
  // EngagementConsent is an append-only ledger enforced by a database trigger,
  // so it cannot be deleted here -- and DisclosureDocument and Counselor are
  // then pinned by its onDelete: Restrict foreign keys. Those rows are left for
  // `npm run test:db:reset` to clear, the documented pattern for this suite;
  // every fixture key is RUN-stamped, so leftovers never collide with a re-run.
  // What is unprotected is removed, to keep the footprint small.
  await prisma.caseHandoff.deleteMany({ where: { counselingSessionId: { in: sessionIds } } })
  await prisma.notification.deleteMany({ where: { userId: { in: userIds } } })
  await prisma.counselingSession.deleteMany({ where: { id: { in: sessionIds } } })
  await prisma.user.deleteMany({ where: { id: { in: userIds } } })
  await prisma.$disconnect()
})

async function counselorOf(sessionId: string): Promise<string | null> {
  const s = await prisma.counselingSession.findUnique({ where: { id: sessionId }, select: { counselorId: true } })
  return s?.counselorId ?? null
}

describe('proposeHandoff guards', () => {
  it('refuses a self-handoff', async () => {
    const { subjectId } = await makeClient()
    const a = await makeCounselor('self-a')
    const sessionId = await makeSession(subjectId, a)
    expect(await proposeHandoff({ sessionId, fromCounselorId: a, toCounselorId: a, reason: 'x' })).toEqual({
      ok: false,
      reason: 'self_handoff',
    })
  })

  it('refuses a counselor who does not hold the case', async () => {
    const { subjectId } = await makeClient()
    const a = await makeCounselor('owner')
    const b = await makeCounselor('stranger')
    const c = await makeCounselor('target')
    const sessionId = await makeSession(subjectId, a)
    // b does not hold this session.
    expect(await proposeHandoff({ sessionId, fromCounselorId: b, toCounselorId: c, reason: 'x' })).toEqual({
      ok: false,
      reason: 'not_your_case',
    })
  })

  it('refuses an unapproved target', async () => {
    const { subjectId } = await makeClient()
    const a = await makeCounselor('appr-from')
    const b = await makeCounselor('unapproved', 'CLINICAL_THERAPIST', false)
    const sessionId = await makeSession(subjectId, a)
    expect(await proposeHandoff({ sessionId, fromCounselorId: a, toCounselorId: b, reason: 'x' })).toEqual({
      ok: false,
      reason: 'target_not_approved',
    })
  })

  it('refuses a target of a different provider type', async () => {
    const { subjectId } = await makeClient()
    const a = await makeCounselor('clinical-from', 'CLINICAL_THERAPIST')
    const b = await makeCounselor('pastoral-to', 'PASTORAL_COACH')
    const sessionId = await makeSession(subjectId, a, 'CLINICAL_THERAPIST')
    expect(await proposeHandoff({ sessionId, fromCounselorId: a, toCounselorId: b, reason: 'x' })).toEqual({
      ok: false,
      reason: 'provider_mismatch',
    })
  })
})

describe('proposeHandoff records and notifies without moving the case', () => {
  it('creates a PROPOSED handoff, notifies the client, and leaves counselorId untouched', async () => {
    const { userId, subjectId } = await makeClient()
    const a = await makeCounselor('hold-a')
    const b = await makeCounselor('take-b')
    const sessionId = await makeSession(subjectId, a)

    const result = await proposeHandoff({ sessionId, fromCounselorId: a, toCounselorId: b, reason: 'going on leave' })
    expect(result.ok).toBe(true)

    // The case has NOT moved -- this is the consent-safety guarantee.
    expect(await counselorOf(sessionId)).toBe(a)

    const handoff = await prisma.caseHandoff.findFirst({ where: { counselingSessionId: sessionId } })
    expect(handoff.status).toBe('PROPOSED')
    expect(handoff.toCounselorId).toBe(b)

    // The client was notified.
    const notes = await prisma.notification.findMany({ where: { userId } })
    expect(notes.some((n: { title: string }) => /handoff/i.test(n.title))).toBe(true)
  })

  it('refuses a second open proposal for the same case', async () => {
    const { subjectId } = await makeClient()
    const a = await makeCounselor('dup-a')
    const b = await makeCounselor('dup-b')
    const sessionId = await makeSession(subjectId, a)
    await proposeHandoff({ sessionId, fromCounselorId: a, toCounselorId: b, reason: 'first' })
    expect(await proposeHandoff({ sessionId, fromCounselorId: a, toCounselorId: b, reason: 'second' })).toEqual({
      ok: false,
      reason: 'already_proposed',
    })
  })
})

describe('respondToHandoff', () => {
  it('lets the client accept, records it, and STILL does not move the case', async () => {
    const { userId, subjectId } = await makeClient()
    const a = await makeCounselor('resp-a')
    const b = await makeCounselor('resp-b')
    const sessionId = await makeSession(subjectId, a)
    const proposed = await proposeHandoff({ sessionId, fromCounselorId: a, toCounselorId: b, reason: 'leave' })

    const res = await respondToHandoff({ handoffId: proposed.handoffId, actingUserId: userId, accept: true })
    expect(res).toEqual({ ok: true, status: 'ACCEPTED' })
    // Access still follows the consent flow; acceptance alone grants nothing.
    expect(await counselorOf(sessionId)).toBe(a)
  })

  it('refuses a response from someone other than the client', async () => {
    const { subjectId } = await makeClient()
    const other = await makeClient()
    const a = await makeCounselor('who-a')
    const b = await makeCounselor('who-b')
    const sessionId = await makeSession(subjectId, a)
    const proposed = await proposeHandoff({ sessionId, fromCounselorId: a, toCounselorId: b, reason: 'x' })

    expect(await respondToHandoff({ handoffId: proposed.handoffId, actingUserId: other.userId, accept: true })).toEqual({
      ok: false,
      reason: 'not_your_case',
    })
  })

  it('will not answer a handoff twice', async () => {
    const { userId, subjectId } = await makeClient()
    const a = await makeCounselor('twice-a')
    const b = await makeCounselor('twice-b')
    const sessionId = await makeSession(subjectId, a)
    const proposed = await proposeHandoff({ sessionId, fromCounselorId: a, toCounselorId: b, reason: 'x' })
    await respondToHandoff({ handoffId: proposed.handoffId, actingUserId: userId, accept: false })
    expect(await respondToHandoff({ handoffId: proposed.handoffId, actingUserId: userId, accept: true })).toEqual({
      ok: false,
      reason: 'not_open',
    })
  })
})

describe('cancelHandoff', () => {
  it('lets the proposing counselor withdraw, and nobody else', async () => {
    const { subjectId } = await makeClient()
    const a = await makeCounselor('cancel-a')
    const b = await makeCounselor('cancel-b')
    const sessionId = await makeSession(subjectId, a)
    const proposed = await proposeHandoff({ sessionId, fromCounselorId: a, toCounselorId: b, reason: 'x' })

    expect(await cancelHandoff({ handoffId: proposed.handoffId, actingCounselorId: b })).toEqual({
      ok: false,
      reason: 'not_yours',
    })
    expect(await cancelHandoff({ handoffId: proposed.handoffId, actingCounselorId: a })).toEqual({ ok: true })
  })
})

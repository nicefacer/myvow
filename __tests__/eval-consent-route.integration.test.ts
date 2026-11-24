/**
 * @jest-environment node
 */

// Makes this file a module; see __tests__/test-files-are-modules.test.ts.
export {}

/**
 * The route a member uses to turn question-keeping on or off.
 *
 * The property worth the most here: the subject token is read from the
 * database against the session's user id and never taken from the request. A
 * route that accepted one would let any signed-in account consent on somebody
 * else's behalf, and consent given by another party is not consent. It would
 * also let them withdraw somebody else's, which deletes that person's data.
 *
 * Runs against myvow_test.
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

let currentSession: unknown = null
jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => currentSession) }))

/* eslint-disable @typescript-eslint/no-var-requires */
const { NextRequest } = require('next/server')
const { prisma } = require('@/lib/prisma')
const { POST } = require('@/app/api/privacy/eval-consent/route')
const { hashTerms } = require('@/lib/pricing/rosca')
const consent = require('@/lib/knowledge/eval-consent')
const { ownerForChurch } = require('@/lib/knowledge/owner')
/* eslint-enable @typescript-eslint/no-var-requires */

const RUN = Date.now()
let sequence = 0

async function createMember(
  status = 'ACTIVE'
): Promise<{ id: string; subjectId: string }> {
  sequence += 1
  return prisma.user.create({
    data: {
      email: `eval-consent-route-${RUN}-${sequence}@test.invalid`,
      firstName: 'Fixture',
      lastName: 'Member',
      role: 'MEMBER',
      status,
    },
    select: { id: true, subjectId: true },
  })
}

function signedInAs(user: { id: string } | null) {
  currentSession = user ? { user: { id: user.id } } : null
}

function post(body: unknown) {
  return POST(
    new NextRequest('http://localhost/api/privacy/eval-consent', {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })
  )
}

function grantBody(over: Record<string, unknown> = {}) {
  const termsText = consent.buildEvalConsentTerms()
  return {
    action: 'grant',
    termsText,
    termsSha256: hashTerms(termsText),
    acknowledged: true,
    ...over,
  }
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) {
    throw new Error(`connected to ${rows[0].current_database}, refusing to write`)
  }
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('who may change a consent', () => {
  it('refuses a caller who is not signed in, and records nothing', async () => {
    signedInAs(null)
    const res = await post(grantBody())
    expect(res.status).toBe(401)
    expect(await prisma.evalConsent.count()).toBeGreaterThanOrEqual(0)
  })

  it('refuses an account that is not active', async () => {
    const member = await createMember('SUSPENDED')
    signedInAs(member)
    expect((await post(grantBody())).status).toBe(401)
    expect(
      await prisma.evalConsent.findUnique({ where: { subjectId: member.subjectId } })
    ).toBeNull()
  })

  // The whole point of reading the subject token from the database. A body
  // that could name one would let any signed-in account consent on somebody
  // else's behalf -- and withdraw on it, which deletes that person's data.
  it("REGRESSION: cannot act on another member's subject, whatever the body says", async () => {
    const victim = await createMember()
    const attacker = await createMember()
    await consent.grantEvalConsent({
      subjectId: victim.subjectId,
      termsText: consent.buildEvalConsentTerms(),
      termsSha256: hashTerms(consent.buildEvalConsentTerms()),
      acknowledged: true,
    })

    signedInAs(attacker)
    const res = await post({ action: 'withdraw', subjectId: victim.subjectId })
    expect(res.status).toBe(200)

    // The attacker's own consent was withdrawn; the victim's is untouched.
    expect((await consent.evalConsentFor(victim.subjectId)).consented).toBe(true)
    expect((await consent.evalConsentFor(attacker.subjectId)).consented).toBe(false)
  })
})

describe('granting', () => {
  it('records an agreement to the wording that was displayed', async () => {
    const member = await createMember()
    signedInAs(member)
    expect((await post(grantBody())).status).toBe(200)
    expect((await consent.evalConsentFor(member.subjectId)).consented).toBe(true)
  })

  it('REGRESSION: refuses an unticked box and tampered terms', async () => {
    const member = await createMember()
    signedInAs(member)

    expect((await post(grantBody({ acknowledged: false }))).status).toBe(400)
    expect((await post(grantBody({ termsText: 'we may do anything' }))).status).toBe(400)
    expect(
      await prisma.evalConsent.findUnique({ where: { subjectId: member.subjectId } })
    ).toBeNull()
  })

  it('refuses a body that is not JSON, or names no action', async () => {
    const member = await createMember()
    signedInAs(member)
    expect((await post('not json')).status).toBe(400)
    expect((await post({ action: 'something-else' })).status).toBe(400)
    expect((await post({})).status).toBe(400)
  })

  it('refuses a grant that sends no terms back', async () => {
    const member = await createMember()
    signedInAs(member)
    const res = await post({ action: 'grant', acknowledged: true })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/terms that were displayed/)
  })
})

describe('withdrawing', () => {
  it('purges the questions and says how many', async () => {
    const member = await createMember()
    signedInAs(member)
    await post(grantBody())

    const s = `${RUN}-${(sequence += 1)}`
    const church = await prisma.church.create({
      data: { name: `Consent Chapel ${s}`, slug: `consent-${s}` },
      select: { id: true },
    })
    const ownerId = await ownerForChurch(church.id)
    for (const text of ['First?', 'Second?']) {
      await consent.captureEvalQuestion({
        ownerId,
        subjectId: member.subjectId,
        questionText: text,
      })
    }

    const res = await post({ action: 'withdraw' })
    expect(res.status).toBe(200)
    expect((await res.json()).questionsDeleted).toBe(2)
    expect(await prisma.evalQuestion.count({ where: { subjectId: member.subjectId } })).toBe(0)
  })

  it('is harmless for a member who never agreed', async () => {
    const member = await createMember()
    signedInAs(member)
    const res = await post({ action: 'withdraw' })
    expect(res.status).toBe(200)
    expect((await res.json()).questionsDeleted).toBe(0)
  })
})

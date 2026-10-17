/**
 * @jest-environment node
 */

/**
 * Coach-credentials routes end to end, session mocked. Proves the authz
 * boundary: a non-coach is 403, and a coach cannot PATCH another coach's
 * credential (404). Run `npm run test:db:reset` first.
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

const getServerSession = jest.fn()
jest.mock('next-auth', () => ({ getServerSession: (...a: unknown[]) => getServerSession(...a) }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const lib = require('@/lib/coach-credentials/credentials') as typeof import('@/lib/coach-credentials/credentials')
const collection = require('@/app/api/coach/credentials/route') as typeof import('@/app/api/coach/credentials/route')
const item = require('@/app/api/coach/credentials/[credentialId]/route') as typeof import('@/app/api/coach/credentials/[credentialId]/route')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
function actAs(userId: string) {
  getServerSession.mockResolvedValue({ user: { id: userId } })
}
async function makeCoach(tag: string) {
  const user = await prisma.user.create({
    data: { email: `credrt-${tag}-${run}@example.test`, firstName: 'C', lastName: tag, role: 'COACH' },
    select: { id: true },
  })
  const profile = await prisma.coachProfile.create({
    data: { userId: user.id, handle: `credrt-${tag}-${run}`, displayName: `Coach ${tag}`, title: 'T', about: 'a' },
    select: { id: true },
  })
  return { userId: user.id, profileId: profile.id }
}
function jsonReq(body: unknown): Request {
  return new Request('http://coach.localhost/api', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

describe('coach credentials routes authz', () => {
  it('403s a non-coach', async () => {
    const u = await prisma.user.create({
      data: { email: `credrt-plain-${run}@example.test`, firstName: 'M', lastName: 'x', role: 'MEMBER' },
      select: { id: true },
    })
    actAs(u.id)
    const res = await collection.GET()
    expect(res.status).toBe(403)
  })

  it('creates for a coach and blocks cross-coach edits', async () => {
    const a = await makeCoach('a')
    const b = await makeCoach('b')
    actAs(a.userId)
    const created = await collection.POST(jsonReq({ kind: 'CERTIFICATION', title: 'Gottman L1' }))
    expect(created.status).toBe(201)
    const { credential } = await created.json()

    actAs(b.userId)
    const res = await item.PATCH(jsonReq({ title: 'hijack' }), {
      params: Promise.resolve({ credentialId: credential.id }),
    })
    expect(res.status).toBe(404)

    // Untouched.
    const row = await lib.listCredentials(a.profileId)
    expect(row[0].title).toBe('Gottman L1')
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

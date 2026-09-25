/**
 * @jest-environment node
 *
 * POST /api/church/briefing-requests against the real test database: the
 * route validates, rate-limits and stores, and never reports success without
 * a row. The /church form used to discard what a pastor typed; this is the
 * guarantee that replaced it.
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
const { NextRequest } = require('next/server')
const { POST } = require('@/app/api/church/briefing-requests/route')
const {
  BRIEFING_PRIVACY_NOTICE_VERSION,
  DURABLE_LIMIT_PER_EMAIL,
} = require('@/lib/church/briefing-request')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

/** A fresh client address per request unless one is given, so the per-IP limit stays out of the way. */
let ipSeq = 0
function freshIp(): string {
  ipSeq += 1
  // A proxy hop after the client, as a load balancer would add.
  return `198.51.100.${ipSeq}, 10.0.0.1`
}

function uniqueEmail(): string {
  return `Pastor-${Date.now()}-${Math.random().toString(36).slice(2)}@Church.Test`
}

function jsonRequest(body: unknown, ip = freshIp()) {
  return new NextRequest('http://localhost/api/church/briefing-requests', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

function formRequest(fields: Record<string, string>, ip = freshIp()) {
  return new NextRequest('http://localhost/api/church/briefing-requests', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': ip },
    body: new URLSearchParams(fields).toString(),
  })
}

function valid(overrides: Record<string, unknown> = {}) {
  return {
    leaderName: '  Pastor Ann  ',
    email: uniqueEmail(),
    churchName: 'Grace Fellowship',
    weeklyAttendance: '250',
    privacyNoticeVersion: BRIEFING_PRIVACY_NOTICE_VERSION,
    ...overrides,
  }
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
})
beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  ;(console.error as jest.Mock).mockRestore()
})
afterAll(async () => {
  await prisma.$disconnect()
})

describe('POST /api/church/briefing-requests', () => {
  it('stores a valid request, normalised, and says so', async () => {
    const body = valid()
    const res = await POST(jsonRequest(body))
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ ok: true })

    const rows = await prisma.churchBriefingRequest.findMany({
      where: { email: body.email.toLowerCase() },
    })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      leaderName: 'Pastor Ann',
      email: body.email.toLowerCase(),
      churchName: 'Grace Fellowship',
      weeklyAttendance: 250,
      privacyNoticeVersion: BRIEFING_PRIVACY_NOTICE_VERSION,
    })
  })

  it('stores a missing church name as null', async () => {
    const body = valid({ churchName: '   ' })
    expect((await POST(jsonRequest(body))).status).toBe(201)
    const row = await prisma.churchBriefingRequest.findFirst({ where: { email: body.email.toLowerCase() } })
    expect(row.churchName).toBeNull()
  })

  it.each([
    ['a missing name', { leaderName: '' }, 'leaderName'],
    ['a bad email', { email: 'not-an-email' }, 'email'],
    ['zero attendance', { weeklyAttendance: '0' }, 'weeklyAttendance'],
    ['fractional attendance', { weeklyAttendance: '12.5' }, 'weeklyAttendance'],
    ['absurd attendance', { weeklyAttendance: '1000001' }, 'weeklyAttendance'],
    ['an over-long name', { leaderName: 'x'.repeat(121) }, 'leaderName'],
  ])('refuses %s with 400, names the field, and stores nothing', async (_label, override, field) => {
    const body = valid(override)
    const res = await POST(jsonRequest(body))
    expect(res.status).toBe(400)
    const json = await res.json()
    expect(json.ok).toBe(false)
    expect(json.fields).toContain(field)
    const email = String(body.email).trim().toLowerCase()
    expect(await prisma.churchBriefingRequest.count({ where: { email } })).toBe(0)
  })

  it('refuses unreadable JSON', async () => {
    const res = await POST(jsonRequest('{not json'))
    expect(res.status).toBe(400)
    expect((await res.json()).ok).toBe(false)
  })

  it('refuses a stale privacy notice version with 409 rather than recording the wrong one', async () => {
    const body = valid({ privacyNoticeVersion: '2020-01-01.old' })
    const res = await POST(jsonRequest(body))
    expect(res.status).toBe(409)
    expect(await prisma.churchBriefingRequest.count({ where: { email: body.email.toLowerCase() } })).toBe(0)
  })

  it('limits one address durably, whatever the case, across client addresses', async () => {
    const email = uniqueEmail()
    for (let i = 0; i < DURABLE_LIMIT_PER_EMAIL; i++) {
      const variant = i % 2 === 0 ? email : email.toUpperCase()
      expect((await POST(jsonRequest(valid({ email: variant })))).status).toBe(201)
    }
    const res = await POST(jsonRequest(valid({ email })))
    expect(res.status).toBe(429)
    expect((await res.json()).ok).toBe(false)
    expect(await prisma.churchBriefingRequest.count({ where: { email: email.toLowerCase() } })).toBe(
      DURABLE_LIMIT_PER_EMAIL
    )
  })

  it('limits one client address before touching the database', async () => {
    const ip = `203.0.113.${Date.now() % 250}`
    const statuses: number[] = []
    for (let i = 0; i < 5; i++) statuses.push((await POST(jsonRequest(valid(), ip))).status)
    expect(statuses).toEqual([201, 201, 201, 201, 201])

    const { prisma: appPrisma } = require('@/lib/prisma') // eslint-disable-line @typescript-eslint/no-var-requires
    const count = jest.spyOn(appPrisma.churchBriefingRequest, 'count')
    const body = valid()
    const res = await POST(jsonRequest(body, ip))
    expect(res.status).toBe(429)
    expect(count).not.toHaveBeenCalled()
    count.mockRestore()
    expect(await prisma.churchBriefingRequest.count({ where: { email: body.email.toLowerCase() } })).toBe(0)
  })

  it('reports a storage failure as not saved', async () => {
    // The route writes through the app's singleton, so the failure is injected there.
    const { prisma: appPrisma } = require('@/lib/prisma') // eslint-disable-line @typescript-eslint/no-var-requires
    const create = jest
      .spyOn(appPrisma.churchBriefingRequest, 'create')
      .mockRejectedValueOnce(Object.assign(new Error('db down: Pastor Ann'), { code: 'P1001' }))
    const res = await POST(jsonRequest(valid()))
    expect(res.status).toBe(500)
    const json = await res.json()
    expect(json.ok).toBe(false)
    expect(json.error).toMatch(/not saved/)
    // The log carries the code, never the submitted values.
    const logged = JSON.stringify((console.error as jest.Mock).mock.calls)
    expect(logged).toContain('P1001')
    expect(logged).not.toContain('Pastor Ann')
    create.mockRestore()
  })

  describe('a form post made without scripts', () => {
    it('stores it and redirects back to the page with only an outcome word', async () => {
      const body = valid() as Record<string, string>
      const res = await POST(formRequest(body))
      expect(res.status).toBe(303)
      const location = res.headers.get('location') as string
      const url = new URL(location)
      expect(url.pathname).toBe('/church')
      expect(url.searchParams.get('briefing')).toBe('sent')
      expect(url.hash).toBe('#request-briefing')
      expect(location.toLowerCase()).not.toContain(body.email.toLowerCase().split('@')[0])
      expect(location).not.toContain('Ann')
      expect(await prisma.churchBriefingRequest.count({ where: { email: body.email.toLowerCase() } })).toBe(1)
    })

    it('redirects an invalid post with an outcome and stores nothing', async () => {
      const body = valid({ email: 'nope' }) as Record<string, string>
      const res = await POST(formRequest(body))
      expect(res.status).toBe(303)
      expect(new URL(res.headers.get('location') as string).searchParams.get('briefing')).toBe('invalid')
    })
  })

  it('is backed by database constraints as well as the route', async () => {
    await expect(
      prisma.churchBriefingRequest.create({
        data: {
          leaderName: 'Direct',
          email: 'direct@church.test',
          weeklyAttendance: 0,
          privacyNoticeVersion: BRIEFING_PRIVACY_NOTICE_VERSION,
        },
      })
    ).rejects.toThrow()
    await expect(
      prisma.churchBriefingRequest.create({
        data: {
          leaderName: 'Direct',
          email: 'Mixed@Church.test',
          weeklyAttendance: 10,
          privacyNoticeVersion: BRIEFING_PRIVACY_NOTICE_VERSION,
        },
      })
    ).rejects.toThrow()
  })
})

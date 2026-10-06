/**
 * @jest-environment node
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

let currentSession: any = null
jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => currentSession) }))

/* eslint-disable @typescript-eslint/no-var-requires */
const { NextRequest } = require('next/server')
const { prisma } = require('@/lib/prisma')
const { POST, DELETE } = require('@/app/api/notifications/push/subscribe/route')
const { GET } = require('@/app/api/notifications/push/key/route')
/* eslint-enable @typescript-eslint/no-var-requires */

const RUN = Date.now()
let seq = 0

async function makeUser(): Promise<string> {
  seq += 1
  const u = await prisma.user.create({
    data: { email: `push-api-${RUN}-${seq}@test.invalid`, firstName: 'P', lastName: 'U' },
    select: { id: true },
  })
  return u.id
}

function req(method: string, body: unknown) {
  return new NextRequest('http://localhost/api/notifications/push/subscribe', {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

const sub = (endpoint: string, auth = 'auth-1') => ({
  endpoint,
  keys: { p256dh: 'p256dh-1', auth },
  userAgent: 'jest',
})

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
})
afterAll(async () => {
  await prisma.$disconnect()
})
beforeEach(() => {
  currentSession = null
})

describe('POST /api/notifications/push/subscribe', () => {
  it('401 when signed out', async () => {
    const res = await POST(req('POST', sub(`https://fcm.googleapis.com/${RUN}/anon`)))
    expect(res.status).toBe(401)
    expect(await prisma.pushSubscription.count({ where: { endpoint: { contains: `${RUN}/anon` } } })).toBe(0)
  })

  it('saves a subscription for the caller', async () => {
    const userId = await makeUser()
    currentSession = { user: { id: userId } }
    const endpoint = `https://fcm.googleapis.com/${RUN}/save`
    const res = await POST(req('POST', sub(endpoint)))
    expect(res.status).toBe(200)
    const row = await prisma.pushSubscription.findUnique({ where: { endpoint } })
    expect(row).toMatchObject({ userId, p256dh: 'p256dh-1', auth: 'auth-1', userAgent: 'jest' })
  })

  it('is idempotent on endpoint: re-post updates, still one row', async () => {
    const userId = await makeUser()
    currentSession = { user: { id: userId } }
    const endpoint = `https://fcm.googleapis.com/${RUN}/idem`
    await POST(req('POST', sub(endpoint, 'auth-old')))
    const res = await POST(req('POST', sub(endpoint, 'auth-new')))
    expect(res.status).toBe(200)
    const rows = await prisma.pushSubscription.findMany({ where: { endpoint } })
    expect(rows).toHaveLength(1)
    expect(rows[0].auth).toBe('auth-new')
  })

  it('400 on a malformed body', async () => {
    const userId = await makeUser()
    currentSession = { user: { id: userId } }
    expect((await POST(req('POST', { endpoint: 'not-a-url', keys: { p256dh: 'a', auth: 'b' } }))).status).toBe(400)
    expect((await POST(req('POST', { endpoint: 'https://fcm.googleapis.com/x' }))).status).toBe(400)
    expect(
      (await POST(req('POST', { endpoint: 'http://push.invalid/x', keys: { p256dh: 'a', auth: 'b' } }))).status,
    ).toBe(400)
  })
})

describe('POST push endpoint host allowlist (SSRF)', () => {
  it('accepts known push service hosts', async () => {
    const userId = await makeUser()
    currentSession = { user: { id: userId } }
    for (const [i, host] of [
      'fcm.googleapis.com',
      'updates.push.services.mozilla.com',
      'wns2-par02p.notify.windows.com',
      'web.push.apple.com',
    ].entries()) {
      const endpoint = `https://${host}/${RUN}/allow${i}`
      expect((await POST(req('POST', sub(endpoint)))).status).toBe(200)
      expect(await prisma.pushSubscription.count({ where: { endpoint } })).toBe(1)
    }
  })

  it('rejects internal and unknown hosts with 400 and creates no row', async () => {
    const userId = await makeUser()
    currentSession = { user: { id: userId } }
    const bad = [
      `https://169.254.169.254/${RUN}/latest/meta-data`,
      `https://evil.example/${RUN}/x`,
      `https://fcm.googleapis.com.evil.example/${RUN}/x`,
      `https://evilgoogleapis.com/${RUN}/x`,
      `https://user:pw@evil.example/${RUN}/x`,
      `https://localhost/${RUN}/x`,
    ]
    for (const endpoint of bad) {
      const res = await POST(req('POST', sub(endpoint)))
      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error: 'Invalid subscription' })
    }
    expect(await prisma.pushSubscription.count({ where: { endpoint: { contains: `/${RUN}/` }, userId } })).toBe(0)
  })
})

describe('DELETE /api/notifications/push/subscribe', () => {
  it('401 when signed out', async () => {
    const res = await DELETE(req('DELETE', { endpoint: 'https://fcm.googleapis.com/x' }))
    expect(res.status).toBe(401)
  })

  it('removes the caller own subscription', async () => {
    const userId = await makeUser()
    currentSession = { user: { id: userId } }
    const endpoint = `https://fcm.googleapis.com/${RUN}/del`
    await POST(req('POST', sub(endpoint)))
    const res = await DELETE(req('DELETE', { endpoint }))
    expect(res.status).toBe(200)
    expect(await prisma.pushSubscription.count({ where: { endpoint } })).toBe(0)
  })

  it('does not remove someone else subscription', async () => {
    const owner = await makeUser()
    const other = await makeUser()
    const endpoint = `https://fcm.googleapis.com/${RUN}/theirs`
    currentSession = { user: { id: owner } }
    await POST(req('POST', sub(endpoint)))
    currentSession = { user: { id: other } }
    const res = await DELETE(req('DELETE', { endpoint }))
    expect(res.status).toBe(200)
    expect(await prisma.pushSubscription.count({ where: { endpoint, userId: owner } })).toBe(1)
  })
})

describe('GET /api/notifications/push/key', () => {
  const original = process.env.VAPID_PUBLIC_KEY
  afterEach(() => {
    if (original === undefined) delete process.env.VAPID_PUBLIC_KEY
    else process.env.VAPID_PUBLIC_KEY = original
  })

  it('401 when signed out', async () => {
    const res = await GET()
    expect(res.status).toBe(401)
  })

  it('returns null when the env var is unset', async () => {
    delete process.env.VAPID_PUBLIC_KEY
    currentSession = { user: { id: 'u1' } }
    const res = await GET()
    expect(await res.json()).toEqual({ key: null })
  })

  it('returns the public key when set', async () => {
    process.env.VAPID_PUBLIC_KEY = 'BPublicKeyForTest'
    currentSession = { user: { id: 'u1' } }
    const res = await GET()
    expect(await res.json()).toEqual({ key: 'BPublicKeyForTest' })
  })
})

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
const { GET, PUT } = require('@/app/api/notifications/preferences/route')
const { CATEGORIES, DEFAULT_PREFS } = require('@/lib/notifications/categories')
/* eslint-enable @typescript-eslint/no-var-requires */

const RUN = Date.now()
let seq = 0

async function makeUser(): Promise<string> {
  seq += 1
  const u = await prisma.user.create({
    data: { email: `prefs-${RUN}-${seq}@test.invalid`, firstName: 'P', lastName: 'U' },
    select: { id: true },
  })
  return u.id
}

function put(body: unknown) {
  return new NextRequest('http://localhost/api/notifications/preferences', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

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

describe('/api/notifications/preferences', () => {
  it('401 when signed out (GET and PUT)', async () => {
    expect((await GET()).status).toBe(401)
    const res = await PUT(put({ category: 'chat', email: true }))
    expect(res.status).toBe(401)
  })

  it('GET returns DEFAULT_PREFS for every category when no rows exist', async () => {
    const userId = await makeUser()
    currentSession = { user: { id: userId } }
    const res = await GET()
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(Object.keys(body).sort()).toEqual([...CATEGORIES].sort())
    expect(body).toEqual(DEFAULT_PREFS)
  })

  it('PUT upserts one category and GET reflects it; other fields and categories keep defaults', async () => {
    const userId = await makeUser()
    currentSession = { user: { id: userId } }

    const res = await PUT(put({ category: 'chat', email: true }))
    expect(res.status).toBe(200)
    let body = await (await GET()).json()
    expect(body.chat).toEqual({ email: true, push: DEFAULT_PREFS.chat.push })
    expect(body.billing).toEqual(DEFAULT_PREFS.billing)

    // Second PUT updates the same row (still one row) and keeps the other field.
    expect((await PUT(put({ category: 'chat', push: true }))).status).toBe(200)
    body = await (await GET()).json()
    expect(body.chat).toEqual({ email: true, push: true })
    expect(await prisma.notificationPreference.count({ where: { userId, category: 'chat' } })).toBe(1)

    // Turning off a default-on channel persists.
    expect((await PUT(put({ category: 'billing', email: false }))).status).toBe(200)
    body = await (await GET()).json()
    expect(body.billing.email).toBe(false)
  })

  it('PUT accepts a full map and applies all of it', async () => {
    const userId = await makeUser()
    currentSession = { user: { id: userId } }
    const res = await PUT(put({ group: { email: false, push: true }, friends: { email: true } }))
    expect(res.status).toBe(200)
    const body = await (await GET()).json()
    expect(body.group).toEqual({ email: false, push: true })
    expect(body.friends).toEqual({ email: true, push: DEFAULT_PREFS.friends.push })
  })

  it('rejects an unknown category with 400 and writes nothing (even in a mixed map)', async () => {
    const userId = await makeUser()
    currentSession = { user: { id: userId } }
    expect((await PUT(put({ category: 'nope', email: true }))).status).toBe(400)
    expect((await PUT(put({ chat: { email: true }, nope: { email: true } }))).status).toBe(400)
    expect(await prisma.notificationPreference.count({ where: { userId } })).toBe(0)
  })

  it('rejects malformed bodies and non-boolean values with 400', async () => {
    const userId = await makeUser()
    currentSession = { user: { id: userId } }
    expect((await PUT(put('not json'))).status).toBe(400)
    expect((await PUT(put({}))).status).toBe(400)
    expect((await PUT(put({ category: 'chat' }))).status).toBe(400)
    expect((await PUT(put({ category: 'chat', email: 'yes' }))).status).toBe(400)
    expect(await prisma.notificationPreference.count({ where: { userId } })).toBe(0)
  })

  it('is own-only: one user cannot see or change another users preferences', async () => {
    const a = await makeUser()
    const b = await makeUser()
    currentSession = { user: { id: a } }
    await PUT(put({ category: 'courses', email: true, push: true }))

    currentSession = { user: { id: b } }
    const body = await (await GET()).json()
    expect(body.courses).toEqual(DEFAULT_PREFS.courses)
    await PUT(put({ category: 'courses', email: false }))

    expect(
      await prisma.notificationPreference.findUnique({ where: { userId_category: { userId: a, category: 'courses' } } }),
    ).toMatchObject({ email: true, push: true })
  })
})

/**
 * @jest-environment node
 */
export {}

/**
 * POST /api/admin/broadcast against real Postgres. Email and web push are
 * mocked so only the DB effect (the in-app Notification rows) is asserted.
 */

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

const sendNotificationEmail = jest.fn()
jest.mock('@/lib/email', () => ({
  sendNotificationEmail: (arg: unknown) => sendNotificationEmail(arg),
}))
jest.mock('@/lib/notifications/webpush', () => ({
  sendPush: jest.fn(),
  isPushConfigured: () => false,
}))

/* eslint-disable @typescript-eslint/no-var-requires */
const { NextRequest } = require('next/server')
const { prisma } = require('@/lib/prisma')
const { POST } = require('@/app/api/admin/broadcast/route')
/* eslint-enable @typescript-eslint/no-var-requires */

const RUN = Date.now()
let seq = 0

async function makeUser(role = 'MEMBER'): Promise<{ id: string; email: string }> {
  seq += 1
  return prisma.user.create({
    data: { email: `bcast-${RUN}-${seq}@test.invalid`, firstName: 'B', lastName: 'U', role },
    select: { id: true, email: true },
  })
}

function post(body: unknown) {
  return new NextRequest('http://localhost/api/admin/broadcast', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

let admin: { id: string; email: string }
let member: { id: string; email: string }

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
  member = await makeUser('MEMBER')
  await makeUser('MEMBER')
})
afterAll(async () => {
  await prisma.$disconnect()
})
beforeEach(async () => {
  // Fresh admin per test: the route rate-limits per admin id (5 / 10 min).
  admin = await makeUser('ADMIN')
  currentSession = null
  sendNotificationEmail.mockReset()
})

describe('POST /api/admin/broadcast', () => {
  it('403 for signed-out and non-admin callers, and creates nothing', async () => {
    const title = `forbidden-${RUN}`
    expect((await POST(post({ title, message: 'hi' }))).status).toBe(403)

    currentSession = { user: { email: member.email } }
    const res = await POST(post({ title, message: 'hi' }))
    expect(res.status).toBe(403)
    expect(await prisma.notification.count({ where: { title } })).toBe(0)
  })

  it('400 on invalid input and creates nothing', async () => {
    currentSession = { user: { email: admin.email } }
    expect((await POST(post({ title: '', message: 'x' }))).status).toBe(400)
    expect((await POST(post({ title: 't', message: '   ' }))).status).toBe(400)
    expect((await POST(post({ title: 't', message: 'm', link: 'javascript:alert(1)' }))).status).toBe(400)
    expect((await POST(post('not json'))).status).toBe(400)
  })

  it('ADMIN broadcast creates an in-app announcements row for every user and returns the count', async () => {
    currentSession = { user: { email: admin.email } }
    const title = `ann-${RUN}`
    const res = await POST(post({ title, message: 'Hello everyone', link: '/dashboard' }))
    expect(res.status).toBe(200)
    const body = await res.json()

    const users = await prisma.user.findMany({ where: { deletedAt: null }, select: { id: true } })
    expect(body.recipientCount).toBe(users.length)

    const rows = await prisma.notification.findMany({ where: { title }, select: { userId: true, category: true, link: true } })
    expect(rows).toHaveLength(users.length)
    expect(new Set(rows.map((r: any) => r.userId))).toEqual(new Set(users.map((u: any) => u.id)))
    expect(rows.every((r: any) => r.category === 'announcements' && r.link === '/dashboard')).toBe(true)
  })

  it('a user who disabled announcements email still gets the in-app row', async () => {
    await prisma.notificationPreference.create({
      data: { userId: member.id, category: 'announcements', email: false, push: false },
    })
    currentSession = { user: { email: admin.email } }
    const title = `ann-optout-${RUN}`
    const res = await POST(post({ title, message: 'Opt-out check' }))
    expect(res.status).toBe(200)

    expect(await prisma.notification.count({ where: { title, userId: member.id } })).toBe(1)
    const emailedTo = sendNotificationEmail.mock.calls.map((c) => c[0].to)
    expect(emailedTo).not.toContain(member.email)
  })
})

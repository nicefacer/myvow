/**
 * @jest-environment node
 */
export {} // force module scope, matching the other *.integration.test.ts files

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
const { PrismaClient } = require('@prisma/client')
const { POST: applyForGroup, GET: listMyApplications } = require('@/app/api/groups/applications/route')
const { POST: createGroupInstant } = require('@/app/api/groups/route')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

function req(body?: unknown) {
  return new Request(
    'http://localhost/api/groups/applications',
    body !== undefined ? { method: 'POST', body: JSON.stringify(body) } : undefined
  ) as any
}

async function makeUser(tier?: 'STANDER' | 'MIRACLE') {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`
  const user = await prisma.user.create({
    data: { email: `gapp-${suffix}@test.invalid`, firstName: 'Gapp', lastName: 'Test' },
    select: { id: true, email: true },
  })
  if (tier) {
    await prisma.covenantSubscription.create({ data: { userId: user.id, tier, status: 'ACTIVE' } })
  }
  return user
}

function validOnlineApplication(overrides: Record<string, unknown> = {}) {
  return {
    groupName: 'Faithful Hearts',
    description: 'A weekly online Bible study for covenant marriages.',
    addressLine: null,
    zip: '90210',
    state: 'ONLINE',
    mode: 'ONLINE',
    meetingSchedule: 'Tuesdays 7pm',
    meetingTimezone: 'America/Los_Angeles',
    attestedMemberCount: 6,
    attestationAccepted: true,
    programActivities: ['BIBLE_STUDY', 'PRAYER'],
    ...overrides,
  }
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
})
afterAll(async () => { await prisma.$disconnect() })

describe('Group applications: paid gate + create + list', () => {
  it('a FREE user is refused with the standard 402-style upgrade gate', async () => {
    const u = await makeUser()
    currentSession = { user: { id: u.id, email: u.email } }
    const res = await applyForGroup(req(validOnlineApplication()))
    expect(res.status).toBe(402)
    const body = await res.json()
    expect(body.requiredPlan).toBe('STANDER')
  })

  it('signed-out callers are refused with 401', async () => {
    currentSession = null
    const res = await applyForGroup(req(validOnlineApplication()))
    expect(res.status).toBe(401)
  })

  it('a STANDER user can submit a valid application and it comes back PENDING', async () => {
    const u = await makeUser('STANDER')
    currentSession = { user: { id: u.id, email: u.email } }

    const res = await applyForGroup(req(validOnlineApplication()))
    expect(res.status).toBe(201)
    const { application } = await res.json()
    expect(application.status).toBe('PENDING')
    expect(application.applicantUserId).toBe(u.id)

    const row = await prisma.groupApplication.findUnique({ where: { id: application.id } })
    expect(row?.status).toBe('PENDING')
  })

  it('a STANDER user with an invalid payload (attestation false) gets a 400, not a created row', async () => {
    const u = await makeUser('STANDER')
    currentSession = { user: { id: u.id, email: u.email } }

    const before = await prisma.groupApplication.count({ where: { applicantUserId: u.id } })
    const res = await applyForGroup(req(validOnlineApplication({ attestationAccepted: false })))
    expect(res.status).toBe(400)
    const after = await prisma.groupApplication.count({ where: { applicantUserId: u.id } })
    expect(after).toBe(before)
  })

  it('a MIRACLE user (higher tier) is also allowed to apply', async () => {
    const u = await makeUser('MIRACLE')
    currentSession = { user: { id: u.id, email: u.email } }
    const res = await applyForGroup(req(validOnlineApplication({ groupName: 'Miracle Group' })))
    expect(res.status).toBe(201)
  })

  it('GET lists only the caller own applications, newest first', async () => {
    const u = await makeUser('STANDER')
    const other = await makeUser('STANDER')
    currentSession = { user: { id: other.id, email: other.email } }
    await applyForGroup(req(validOnlineApplication({ groupName: 'Not Mine' })))

    currentSession = { user: { id: u.id, email: u.email } }
    await applyForGroup(req(validOnlineApplication({ groupName: 'First' })))
    await applyForGroup(req(validOnlineApplication({ groupName: 'Second' })))

    const res = await listMyApplications()
    expect(res.status).toBe(200)
    const { applications } = await res.json()
    expect(applications.length).toBe(2)
    expect(applications.every((a: any) => a.applicantUserId === u.id)).toBe(true)
    expect(applications[0].groupName).toBe('Second')
    expect(applications[1].groupName).toBe('First')
  })

  it('GET is 401 for signed-out callers', async () => {
    currentSession = null
    const res = await listMyApplications()
    expect(res.status).toBe(401)
  })
})

describe('POST /api/groups (retired instant create)', () => {
  it('no longer creates a group; returns 409 pointing at the application endpoint', async () => {
    const u = await makeUser('STANDER')
    currentSession = { user: { id: u.id, email: u.email } }

    const before = await prisma.group.count()
    const res = await createGroupInstant(
      new Request('http://localhost/api/groups', { method: 'POST', body: JSON.stringify({ name: 'Instant Group' }) }) as any
    )
    expect(res.status).toBe(409)
    const body = await res.json()
    expect(body.applyAt).toBe('/api/groups/applications')

    const after = await prisma.group.count()
    expect(after).toBe(before)
  })

  it('is still 401 for signed-out callers (fails closed)', async () => {
    currentSession = null
    const res = await createGroupInstant(
      new Request('http://localhost/api/groups', { method: 'POST', body: JSON.stringify({ name: 'X' }) }) as any
    )
    expect(res.status).toBe(401)
  })
})

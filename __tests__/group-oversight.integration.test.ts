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
delete process.env.TOGETHER_API_KEY

let currentSession: any = null
jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => currentSession) }))
jest.mock('@/lib/notifications/notify', () => ({
  notify: jest.fn(async () => undefined),
  notifyMany: jest.fn(async () => undefined),
}))

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const { notifyMany } = require('@/lib/notifications/notify')
const { GET: listGroups } = require('@/app/api/oversight/groups/route')
const { POST: flagGroup } = require('@/app/api/oversight/groups/[id]/flag/route')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

function uniq() {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`
}
function req(body?: unknown) {
  return new Request('http://localhost/api/oversight/groups', body ? { method: 'POST', body: JSON.stringify(body) } : undefined) as any
}
const params = (id: string) => ({ params: Promise.resolve({ id }) })
async function makeUser(role: string, firstName = 'Go') {
  return prisma.user.create({
    data: { email: `go-${uniq()}@test.invalid`, firstName, lastName: 'Oversight', role },
    select: { id: true, email: true },
  })
}
const as = (u: { id: string; email: string } | null, role = 'MEMBER') => {
  currentSession = u ? { user: { id: u.id, email: u.email, role } } : null
}

let groupId: string
let memberEmail: string
const MEMBER_FIRST = `Zelda${Date.now()}`
const POST_BODY = `private-body-${uniq()}`

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
  const owner = await makeUser('MEMBER', MEMBER_FIRST)
  memberEmail = owner.email
  const s = uniq()
  const g = await prisma.group.create({
    data: {
      name: `GO ${s}`,
      createdByUserId: owner.id,
      inviteCode: `go-${s}`,
      isListed: true,
      state: 'ONLINE',
      mode: 'ONLINE',
      memberships: { create: { userId: owner.id, role: 'OWNER' } },
      posts: { create: { authorId: owner.id, content: POST_BODY } },
    },
  })
  groupId = g.id
})
afterAll(async () => { await prisma.$disconnect() })
beforeEach(() => { notifyMany.mockClear(); currentSession = null })

describe('GET /api/oversight/groups', () => {
  it.each(['VOLUNTEER', 'COACH', 'ADMIN', 'SUPER_ADMIN'])('%s can list', async (role) => {
    const u = await makeUser(role)
    as(u, role)
    const res = await listGroups()
    expect(res.status).toBe(200)
    const { groups } = await res.json()
    const g = groups.find((x: any) => x.id === groupId)
    expect(g).toBeTruthy()
    expect(g.memberCount).toBe(1)
    expect(g.postCount).toBe(1)
    expect(g.state).toBe('ONLINE')
    expect(g.mode).toBe('ONLINE')
    expect(g.status).toBe('LISTED')
    expect(g.lastActivityAt).toBeTruthy()
  })

  it('MEMBER, STAFF, GUEST and anonymous get 404', async () => {
    for (const role of ['MEMBER', 'STAFF', 'GUEST']) {
      as(await makeUser(role), role)
      expect((await listGroups()).status).toBe(404)
    }
    as(null)
    expect((await listGroups()).status).toBe(404)
  })

  it('a session claiming an eligible role but backed by a MEMBER row is 404 (role read from DB)', async () => {
    const u = await makeUser('MEMBER')
    as(u, 'ADMIN')
    expect((await listGroups()).status).toBe(404)
  })

  it('returns counts only: no member names/emails, no post bodies, no invite code', async () => {
    as(await makeUser('VOLUNTEER'), 'VOLUNTEER')
    const text = await (await listGroups()).text()
    expect(text).not.toContain(MEMBER_FIRST)
    expect(text).not.toContain(memberEmail)
    expect(text).not.toContain(POST_BODY)
    expect(text).not.toMatch(/inviteCode|email|firstName|content/)
  })

  it('does not list unlisted groups', async () => {
    const owner = await makeUser('MEMBER')
    const s = uniq()
    const hidden = await prisma.group.create({
      data: { name: `GO hidden ${s}`, createdByUserId: owner.id, inviteCode: `go-${s}`, isListed: false },
    })
    as(await makeUser('COACH'), 'COACH')
    const { groups } = await (await listGroups()).json()
    expect(groups.find((x: any) => x.id === hidden.id)).toBeUndefined()
  })
})

describe('POST /api/oversight/groups/[id]/flag', () => {
  it.each(['VOLUNTEER', 'COACH', 'ADMIN'])('%s flag notifies admins (category group)', async (role) => {
    const admin = await makeUser('ADMIN')
    const superAdmin = await makeUser('SUPER_ADMIN')
    const member = await makeUser('MEMBER')
    const u = await makeUser(role)
    as(u, role)
    const res = await flagGroup(req({ reason: 'Looks off' }), params(groupId))
    expect(res.status).toBe(200)
    expect((await res.json()).ok).toBe(true)
    expect(notifyMany).toHaveBeenCalledTimes(1)
    const [ids, payload] = notifyMany.mock.calls[0]
    expect(ids).toEqual(expect.arrayContaining([admin.id, superAdmin.id]))
    expect(ids).not.toContain(member.id)
    if (role !== 'ADMIN') expect(ids).not.toContain(u.id)
    expect(payload.category).toBe('group')
    expect(payload.title).toBe('Group flagged for review')
    expect(payload.message).toContain('Looks off')
    expect(payload.message).not.toContain(u.email)
    // Slice 25a: admins are sent into their own dashboard, not the legacy page.
    expect(payload.link).toBe('/admin/group-oversight')
  })

  it('MEMBER and anonymous get 404 and nothing is notified', async () => {
    as(await makeUser('MEMBER'), 'MEMBER')
    expect((await flagGroup(req({ reason: 'x' }), params(groupId))).status).toBe(404)
    as(null)
    expect((await flagGroup(req({ reason: 'x' }), params(groupId))).status).toBe(404)
    expect(notifyMany).not.toHaveBeenCalled()
  })

  it('requires a reason (400) and a listed group (404)', async () => {
    as(await makeUser('VOLUNTEER'), 'VOLUNTEER')
    expect((await flagGroup(req({ reason: '   ' }), params(groupId))).status).toBe(400)
    expect((await flagGroup(req({ reason: 'x'.repeat(501) }), params(groupId))).status).toBe(400)
    expect((await flagGroup(req({ reason: 'ok' }), params('nope'))).status).toBe(404)
    expect(notifyMany).not.toHaveBeenCalled()
  })

  it('is rate limited per user', async () => {
    as(await makeUser('COACH'), 'COACH')
    let last = 200
    for (let i = 0; i < 12; i++) last = (await flagGroup(req({ reason: 'spam' }), params(groupId))).status
    expect(last).toBe(429)
  })
})

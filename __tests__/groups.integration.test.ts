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

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const { randomBytes } = require('crypto')
const { GET: listGroups } = require('@/app/api/groups/route')
const { POST: joinGroup } = require('@/app/api/groups/join/route')
const { GET: getGroup, DELETE: deleteGroup } = require('@/app/api/groups/[id]/route')
const { POST: leaveGroup } = require('@/app/api/groups/[id]/leave/route')
const { POST: postToGroup } = require('@/app/api/groups/[id]/posts/route')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

function req(body?: unknown) {
  return new Request('http://localhost/api/groups', body ? { method: 'POST', body: JSON.stringify(body) } : undefined) as any
}

async function makeUser() {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`
  return prisma.user.create({
    data: { email: `group-${suffix}@test.invalid`, firstName: 'Grp', lastName: 'Test' },
    select: { id: true, email: true },
  })
}

/**
 * Slice 15a: `POST /api/groups` no longer creates groups instantly (see
 * groups-applications.integration.test.ts for that 409 contract). These
 * join/leave/post/delete tests still need a live Group + OWNER membership
 * to exercise, so this helper creates one directly, mirroring what the
 * retired instant-create endpoint used to do.
 */
async function makeGroup(ownerId: string, name: string) {
  return prisma.group.create({
    data: {
      name,
      createdByUserId: ownerId,
      inviteCode: randomBytes(6).toString('base64url'),
      memberships: { create: { userId: ownerId, role: 'OWNER' } },
    },
  })
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
})
afterAll(async () => { await prisma.$disconnect() })

describe('Community Groups: join/post/leave/delete (creation now via application -- see groups-applications.integration.test.ts)', () => {
  it('a group has an OWNER membership and a usable invite code', async () => {
    const owner = await makeUser()
    const group = await makeGroup(owner.id, 'Prayer Warriors')
    expect(group.inviteCode).toBeTruthy()

    const membership = await prisma.groupMembership.findUnique({
      where: { groupId_userId: { groupId: group.id, userId: owner.id } },
    })
    expect(membership?.role).toBe('OWNER')
  })

  it('another user can join with the invite code, and only then', async () => {
    const owner = await makeUser()
    const joiner = await makeUser()
    const group = await makeGroup(owner.id, 'Wives Circle')

    // Before joining: the group feed is forbidden.
    currentSession = { user: { id: joiner.id, email: joiner.email } }
    const beforeJoin = await getGroup(req(), { params: Promise.resolve({ id: group.id }) })
    expect(beforeJoin.status).toBe(403)

    const joinRes = await joinGroup(req({ inviteCode: group.inviteCode }))
    expect(joinRes.status).toBe(200)

    const afterJoin = await getGroup(req(), { params: Promise.resolve({ id: group.id }) })
    expect(afterJoin.status).toBe(200)
    const { group: detail } = await afterJoin.json()
    expect(detail.isOwner).toBe(false)
    expect(detail.memberCount).toBe(2)
  })

  it('a member can post to the group feed; a non-member cannot', async () => {
    const owner = await makeUser()
    const member = await makeUser()
    const stranger = await makeUser()
    const group = await makeGroup(owner.id, 'Posting Group')
    currentSession = { user: { id: member.id, email: member.email } }
    await joinGroup(req({ inviteCode: group.inviteCode }))

    const postRes = await postToGroup(req({ content: 'Hello group!' }), { params: Promise.resolve({ id: group.id }) })
    expect(postRes.status).toBe(201)
    const { post } = await postRes.json()
    expect(post.moderationStatus).toBe('APPROVED')

    currentSession = { user: { id: stranger.id, email: stranger.email } }
    const strangerPostRes = await postToGroup(req({ content: 'Sneaking in' }), { params: Promise.resolve({ id: group.id }) })
    expect(strangerPostRes.status).toBe(403)
  })

  it('the owner cannot leave (must delete instead); a member can leave', async () => {
    const owner = await makeUser()
    const member = await makeUser()
    const group = await makeGroup(owner.id, 'Leave Test')
    currentSession = { user: { id: member.id, email: member.email } }
    await joinGroup(req({ inviteCode: group.inviteCode }))

    const memberLeave = await leaveGroup(req(), { params: Promise.resolve({ id: group.id }) })
    expect(memberLeave.status).toBe(200)

    currentSession = { user: { id: owner.id, email: owner.email } }
    const ownerLeave = await leaveGroup(req(), { params: Promise.resolve({ id: group.id }) })
    expect(ownerLeave.status).toBe(409)
  })

  it('only the owner can delete the group', async () => {
    const owner = await makeUser()
    const member = await makeUser()
    const group = await makeGroup(owner.id, 'Delete Test')
    currentSession = { user: { id: member.id, email: member.email } }
    await joinGroup(req({ inviteCode: group.inviteCode }))

    const memberDelete = await deleteGroup(req(), { params: Promise.resolve({ id: group.id }) })
    expect(memberDelete.status).toBe(403)

    currentSession = { user: { id: owner.id, email: owner.email } }
    const ownerDelete = await deleteGroup(req(), { params: Promise.resolve({ id: group.id }) })
    expect(ownerDelete.status).toBe(200)

    const gone = await prisma.group.findUnique({ where: { id: group.id } })
    expect(gone).toBeNull()
  })

  it('GET /api/groups (mine) lists only groups the caller belongs to', async () => {
    const owner = await makeUser()
    const outsider = await makeUser()
    await makeGroup(owner.id, 'Mine Only')

    currentSession = { user: { id: outsider.id, email: outsider.email } }
    const res = await listGroups(new Request('http://localhost/api/groups') as any)
    const { groups } = await res.json()
    expect(groups.find((g: any) => g.name === 'Mine Only')).toBeUndefined()
  })
})

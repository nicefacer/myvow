/**
 * @jest-environment node
 */

/**
 * Slice 15b Task 4 backend: owner-remove-member route, atomic leave, and the
 * group detail GET lazily creating the chat conversation. Real Postgres;
 * DATABASE_URL is repointed at myvow_test before requiring @/lib/prisma.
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

let currentSession: any = null
jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => currentSession) }))

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const { ensureGroupConversation } = require('@/lib/groups/chat') as typeof import('@/lib/groups/chat')
const { GET: getGroup } = require('@/app/api/groups/[id]/route') as typeof import('@/app/api/groups/[id]/route')
const { POST: leaveGroup } = require('@/app/api/groups/[id]/leave/route') as typeof import('@/app/api/groups/[id]/leave/route')
const { DELETE: removeMember } = require('@/app/api/groups/[id]/members/[userId]/route') as typeof import('@/app/api/groups/[id]/members/[userId]/route')
/* eslint-enable @typescript-eslint/no-require-imports */

import { randomBytes } from 'crypto'

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

async function makeUser(tag: string) {
  return prisma.user.create({
    data: { email: `gmem-${tag}-${run}@example.test`, firstName: 'G', lastName: tag, role: 'MEMBER' },
    select: { id: true, email: true },
  })
}

async function makeGroup(ownerId: string, memberIds: string[] = []) {
  return prisma.group.create({
    data: {
      name: `Membership group ${randomBytes(3).toString('hex')}`,
      createdByUserId: ownerId,
      inviteCode: randomBytes(6).toString('base64url'),
      memberships: { create: [{ userId: ownerId, role: 'OWNER' }, ...memberIds.map((userId) => ({ userId, role: 'MEMBER' as const }))] },
    },
  })
}

function as(user: { id: string; email: string } | null) {
  currentSession = user ? { user: { id: user.id, email: user.email } } : null
}

const remove = (groupId: string, userId: string) =>
  removeMember(new Request('http://localhost/x', { method: 'DELETE' }) as any, { params: Promise.resolve({ id: groupId, userId }) })

async function isParticipant(conversationId: string, userId: string) {
  return Boolean(
    await prisma.conversationParticipant.findUnique({ where: { conversationId_userId: { conversationId, userId } } })
  )
}

afterAll(async () => {
  await prisma.$disconnect()
})

describe('DELETE /api/groups/[id]/members/[userId]', () => {
  it('lets the owner remove a member and drops their chat participation atomically', async () => {
    const owner = await makeUser('o1')
    const member = await makeUser('m1')
    const group = await makeGroup(owner.id, [member.id])
    const cid = await ensureGroupConversation(group.id)
    expect(await isParticipant(cid, member.id)).toBe(true)

    as(owner)
    const res = await remove(group.id, member.id)
    expect(res.status).toBe(200)
    expect(await prisma.groupMembership.count({ where: { groupId: group.id, userId: member.id } })).toBe(0)
    expect(await isParticipant(cid, member.id)).toBe(false)
    expect(await isParticipant(cid, owner.id)).toBe(true)
  })

  it('404s for a non-owner member (no oracle) and changes nothing', async () => {
    const owner = await makeUser('o2')
    const a = await makeUser('m2a')
    const b = await makeUser('m2b')
    const group = await makeGroup(owner.id, [a.id, b.id])
    const cid = await ensureGroupConversation(group.id)

    as(a)
    expect((await remove(group.id, b.id)).status).toBe(404)
    expect(await isParticipant(cid, b.id)).toBe(true)
    expect(await prisma.groupMembership.count({ where: { groupId: group.id } })).toBe(3)
  })

  it('404s for an outsider, a missing target and a missing group; 401 signed out', async () => {
    const owner = await makeUser('o3')
    const outsider = await makeUser('x3')
    const group = await makeGroup(owner.id)

    as(outsider)
    expect((await remove(group.id, owner.id)).status).toBe(404)
    as(owner)
    expect((await remove(group.id, outsider.id)).status).toBe(404)
    expect((await remove('no-such-group', outsider.id)).status).toBe(404)
    as(null)
    expect((await remove(group.id, outsider.id)).status).toBe(401)
  })

  it('refuses to remove the owner', async () => {
    const owner = await makeUser('o4')
    const group = await makeGroup(owner.id)
    as(owner)
    expect((await remove(group.id, owner.id)).status).toBe(409)
    expect(await prisma.groupMembership.count({ where: { groupId: group.id } })).toBe(1)
  })
})

describe('POST /api/groups/[id]/leave (atomic)', () => {
  it('removes the membership and the chat participant together', async () => {
    const owner = await makeUser('o5')
    const member = await makeUser('m5')
    const group = await makeGroup(owner.id, [member.id])
    const cid = await ensureGroupConversation(group.id)

    as(member)
    const res = await leaveGroup(new Request('http://localhost/x', { method: 'POST' }) as any, { params: Promise.resolve({ id: group.id }) })
    expect(res.status).toBe(200)
    expect(await prisma.groupMembership.count({ where: { groupId: group.id, userId: member.id } })).toBe(0)
    expect(await isParticipant(cid, member.id)).toBe(false)
  })
})

describe('GET /api/groups/[id] chat wiring', () => {
  it('lazily creates the conversation (legacy group) and returns its id and members', async () => {
    const owner = await makeUser('o6')
    const member = await makeUser('m6')
    const group = await makeGroup(owner.id, [member.id])
    expect(await prisma.conversation.count({ where: { groupId: group.id } })).toBe(0)

    as(member)
    const res = await getGroup(new Request('http://localhost/x') as any, { params: Promise.resolve({ id: group.id }) })
    expect(res.status).toBe(200)
    const { group: detail } = await res.json()
    const convo = await prisma.conversation.findUnique({ where: { groupId: group.id } })
    expect(convo).not.toBeNull()
    expect(detail.conversationId).toBe(convo!.id)
    expect(detail.isOwner).toBe(false)
    expect(detail.members.map((m: any) => m.userId).sort()).toEqual([owner.id, member.id].sort())
    expect(detail.members.find((m: any) => m.userId === member.id).isMe).toBe(true)
    expect(detail.members.find((m: any) => m.userId === owner.id).role).toBe('OWNER')
    expect(await isParticipant(convo!.id, member.id)).toBe(true)
  })

  it('still 403s a non-member without creating a conversation', async () => {
    const owner = await makeUser('o7')
    const outsider = await makeUser('x7')
    const group = await makeGroup(owner.id)
    as(outsider)
    const res = await getGroup(new Request('http://localhost/x') as any, { params: Promise.resolve({ id: group.id }) })
    expect(res.status).toBe(403)
    expect(await prisma.conversation.count({ where: { groupId: group.id } })).toBe(0)
  })
})

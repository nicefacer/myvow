/**
 * @jest-environment node
 */

/**
 * Slice 15b Task 2: group conversation + unified messages API, against a real
 * Postgres. DATABASE_URL is repointed at myvow_test before requiring
 * @/lib/prisma. Run `npm run test:db:reset` first if the schema is stale.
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
const { ensureGroupConversation, syncGroupParticipants } = require('@/lib/groups/chat') as typeof import('@/lib/groups/chat')
const { approveApplication } = require('@/lib/groups/applications') as typeof import('@/lib/groups/applications')
const { GET, POST } = require('@/app/api/conversations/[id]/messages/route') as typeof import('@/app/api/conversations/[id]/messages/route')
const { POST: joinGroup } = require('@/app/api/groups/join/route') as typeof import('@/app/api/groups/join/route')
const { POST: leaveGroup } = require('@/app/api/groups/[id]/leave/route') as typeof import('@/app/api/groups/[id]/leave/route')
/* eslint-enable @typescript-eslint/no-require-imports */

import { randomBytes, randomUUID } from 'crypto'

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

async function makeUser(tag: string, displayName: string | null = null) {
  const user = await prisma.user.create({
    data: { email: `gchat-${tag}-${run}@example.test`, firstName: 'G', lastName: tag, role: 'MEMBER', displayName },
    select: { id: true, email: true },
  })
  return user
}

async function makeGroup(ownerId: string, memberIds: string[] = []) {
  return prisma.group.create({
    data: {
      name: `Chat group ${randomBytes(3).toString('hex')}`,
      createdByUserId: ownerId,
      inviteCode: randomBytes(6).toString('base64url'),
      memberships: { create: [{ userId: ownerId, role: 'OWNER' }, ...memberIds.map((userId) => ({ userId, role: 'MEMBER' as const }))] },
    },
  })
}

async function makeMedia(ownerUserId: string, scopeId: string, purpose = 'chat-audio') {
  const id = randomUUID()
  await prisma.mediaObject.create({
    data: {
      id,
      ownerUserId,
      purpose,
      scopeId: scopeId.toLowerCase(),
      key: `${purpose}/${scopeId}/${id}.webm`,
      contentType: 'audio/webm',
      sizeBytes: 10,
      originalName: 'voice.webm',
      status: 'READY',
    },
  })
  return id
}

function as(user: { id: string; email: string } | null) {
  currentSession = user ? { user: { id: user.id, email: user.email } } : null
}

const ctx = (id: string) => ({ params: Promise.resolve({ id }) })
const postReq = (id: string, body: unknown) =>
  POST(new Request(`http://localhost/api/conversations/${id}/messages`, { method: 'POST', body: JSON.stringify(body) }) as any, ctx(id))
const getReq = (id: string, since?: string) =>
  GET(new Request(`http://localhost/api/conversations/${id}/messages${since ? `?since=${encodeURIComponent(since)}` : ''}`) as any, ctx(id))

async function participantIds(conversationId: string) {
  const rows = await prisma.conversationParticipant.findMany({ where: { conversationId }, select: { userId: true } })
  return rows.map((r) => r.userId).sort()
}

afterAll(async () => {
  await prisma.$disconnect()
})

describe('ensureGroupConversation / syncGroupParticipants', () => {
  it('creates the group conversation with every member as a participant, idempotently', async () => {
    const owner = await makeUser('own1')
    const m1 = await makeUser('m1a')
    const m2 = await makeUser('m1b')
    const group = await makeGroup(owner.id, [m1.id, m2.id])

    const first = await ensureGroupConversation(group.id)
    const second = await ensureGroupConversation(group.id)
    expect(second).toBe(first)

    const convo = await prisma.conversation.findUnique({ where: { id: first } })
    expect(convo?.groupId).toBe(group.id)
    expect(await participantIds(first)).toEqual([owner.id, m1.id, m2.id].sort())
    expect(await prisma.conversation.count({ where: { groupId: group.id } })).toBe(1)
  })

  it('reconciles participants when memberships change', async () => {
    const owner = await makeUser('own2')
    const a = await makeUser('m2a')
    const b = await makeUser('m2b')
    const group = await makeGroup(owner.id, [a.id])
    const convoId = await ensureGroupConversation(group.id)

    await prisma.groupMembership.create({ data: { groupId: group.id, userId: b.id, role: 'MEMBER' } })
    await prisma.groupMembership.deleteMany({ where: { groupId: group.id, userId: a.id } })
    await syncGroupParticipants(group.id)
    expect(await participantIds(convoId)).toEqual([owner.id, b.id].sort())
  })

  it('the join and leave routes keep participants in step', async () => {
    const owner = await makeUser('own3')
    const joiner = await makeUser('m3')
    const group = await makeGroup(owner.id)
    const convoId = await ensureGroupConversation(group.id)

    as(joiner)
    const joined = await joinGroup(
      new Request('http://localhost/api/groups/join', { method: 'POST', body: JSON.stringify({ inviteCode: group.inviteCode }) }) as any
    )
    expect(joined.status).toBe(200)
    expect(await participantIds(convoId)).toContain(joiner.id)

    const left = await leaveGroup(new Request('http://localhost/x', { method: 'POST' }) as any, ctx(group.id))
    expect(left.status).toBe(200)
    expect(await participantIds(convoId)).toEqual([owner.id])
  })
})

describe('approveApplication', () => {
  it('creates the group conversation with the owner as a participant', async () => {
    const admin = await makeUser('adm5')
    const applicant = await makeUser('app5')
    const app = await prisma.groupApplication.create({
      data: {
        applicantUserId: applicant.id,
        groupName: `Approved chat ${randomBytes(3).toString('hex')}`,
        description: 'desc',
        zip: '10001',
        state: 'ONLINE',
        mode: 'ONLINE',
        meetingSchedule: 'Weekly',
        attestedMemberCount: 5,
        attestationAccepted: true,
        programActivities: ['PRAYER'],
      },
    })
    const result = await approveApplication(admin.id, app.id)
    expect(result.applied).toBe(true)
    const convo = await prisma.conversation.findUnique({ where: { groupId: result.group!.id } })
    expect(convo).not.toBeNull()
    expect(await participantIds(convo!.id)).toEqual([applicant.id])
  })
})

describe('messages API', () => {
  let owner: { id: string; email: string }
  let member: { id: string; email: string }
  let outsider: { id: string; email: string }
  let convoId: string

  beforeAll(async () => {
    owner = await makeUser('own4', 'Grace Leader')
    member = await makeUser('m4')
    outsider = await makeUser('out4')
    const group = await makeGroup(owner.id, [member.id])
    convoId = await ensureGroupConversation(group.id)
  })

  it('401 when signed out', async () => {
    as(null)
    expect((await postReq(convoId, { kind: 'TEXT', body: 'hi' })).status).toBe(401)
    expect((await getReq(convoId)).status).toBe(401)
  })

  it('a participant posts TEXT, which bumps lastMessageAt', async () => {
    const before = (await prisma.conversation.findUniqueOrThrow({ where: { id: convoId } })).lastMessageAt
    await new Promise((r) => setTimeout(r, 10))
    as(owner)
    const res = await postReq(convoId, { kind: 'TEXT', body: 'Welcome everyone' })
    expect(res.status).toBe(201)
    const { message } = await res.json()
    expect(message).toMatchObject({ kind: 'TEXT', body: 'Welcome everyone', senderName: 'Grace Leader', attachmentMediaId: null })
    const after = (await prisma.conversation.findUniqueOrThrow({ where: { id: convoId } })).lastMessageAt
    expect(after.getTime()).toBeGreaterThan(before.getTime())
  })

  it('rejects an empty TEXT body and a missing attachment', async () => {
    as(owner)
    expect((await postReq(convoId, { kind: 'TEXT', body: '   ' })).status).toBe(400)
    expect((await postReq(convoId, { kind: 'VOICE' })).status).toBe(400)
  })

  it('a non-participant gets 404 on POST and GET (never 403)', async () => {
    as(outsider)
    expect((await postReq(convoId, { kind: 'TEXT', body: 'let me in' })).status).toBe(404)
    expect((await getReq(convoId)).status).toBe(404)
    expect((await postReq('does-not-exist', { kind: 'TEXT', body: 'x' })).status).toBe(404)
  })

  it('the participant check runs before the media check (outsider + media -> 404, no message)', async () => {
    const media = await makeMedia(outsider.id, convoId)
    as(outsider)
    const before = await prisma.message.count({ where: { conversationId: convoId } })
    expect((await postReq(convoId, { kind: 'VOICE', attachmentMediaId: media })).status).toBe(404)
    expect(await prisma.message.count({ where: { conversationId: convoId } })).toBe(before)
  })

  it('a VOICE message with the sender own chat-audio attachment works', async () => {
    const media = await makeMedia(member.id, convoId)
    as(member)
    const res = await postReq(convoId, { kind: 'VOICE', attachmentMediaId: media })
    expect(res.status).toBe(201)
    const { message } = await res.json()
    expect(message).toMatchObject({ kind: 'VOICE', attachmentMediaId: media, body: '', senderName: 'Member' })
  })

  it('media that belongs to someone else, another conversation, or the wrong kind -> 404', async () => {
    const others = await makeMedia(owner.id, convoId)
    const elsewhere = await makeMedia(member.id, randomUUID())
    const audio = await makeMedia(member.id, convoId)
    as(member)
    expect((await postReq(convoId, { kind: 'VOICE', attachmentMediaId: others })).status).toBe(404)
    expect((await postReq(convoId, { kind: 'VOICE', attachmentMediaId: elsewhere })).status).toBe(404)
    expect((await postReq(convoId, { kind: 'IMAGE', attachmentMediaId: audio })).status).toBe(404)
  })

  it('GET ?since returns only newer messages (by id or ISO), oldest first', async () => {
    const group = await makeGroup(owner.id, [member.id])
    const cid = await ensureGroupConversation(group.id)
    as(owner)
    const ids: string[] = []
    for (const body of ['one', 'two', 'three']) {
      const res = await postReq(cid, { kind: 'TEXT', body })
      ids.push((await res.json()).message.id)
      await new Promise((r) => setTimeout(r, 5))
    }

    as(member)
    const all = await (await getReq(cid)).json()
    expect(all.messages.map((m: any) => m.body)).toEqual(['one', 'two', 'three'])

    const byId = await (await getReq(cid, ids[0])).json()
    expect(byId.messages.map((m: any) => m.body)).toEqual(['two', 'three'])

    const byIso = await (await getReq(cid, all.messages[1].createdAt)).json()
    expect(byIso.messages.map((m: any) => m.body)).toEqual(['three'])

    const none = await (await getReq(cid, ids[2])).json()
    expect(none.messages).toEqual([])

    expect((await getReq(cid, 'not-a-real-cursor')).status).toBe(400)
  })
})

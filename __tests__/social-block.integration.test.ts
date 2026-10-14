/**
 * @jest-environment node
 */

/**
 * Slice 15b Task 3: user-level block, direct conversation get-or-create, and
 * block enforcement on 1:1 send + the friend feed, against a real Postgres.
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
const { blockUser, unblockUser, isBlockedEither } = require('@/lib/social/block') as typeof import('@/lib/social/block')
const { POST: blockRoute, DELETE: unblockRoute } = require('@/app/api/social/block/route') as typeof import('@/app/api/social/block/route')
const { POST: directRoute } = require('@/app/api/conversations/direct/route') as typeof import('@/app/api/conversations/direct/route')
const { POST: sendRoute } = require('@/app/api/conversations/[id]/messages/route') as typeof import('@/app/api/conversations/[id]/messages/route')
const { POST: legacySend, PUT: legacyStart } = require('@/app/api/friends/chat/route') as typeof import('@/app/api/friends/chat/route')
const { GET: feedRoute } = require('@/app/api/friends/feed/route') as typeof import('@/app/api/friends/feed/route')
const { ensureGroupConversation } = require('@/lib/groups/chat') as typeof import('@/lib/groups/chat')
/* eslint-enable @typescript-eslint/no-require-imports */

import { randomBytes } from 'crypto'

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

type U = { id: string; email: string }

async function makeUser(tag: string): Promise<U> {
  return prisma.user.create({
    data: { email: `sblock-${tag}-${run}@example.test`, firstName: 'B', lastName: tag, role: 'MEMBER' },
    select: { id: true, email: true },
  })
}

function as(user: U | null) {
  currentSession = user ? { user: { id: user.id, email: user.email } } : null
}

const json = (method: string, body: unknown) =>
  new Request('http://localhost/x', { method, body: JSON.stringify(body) }) as any
const ctx = (id: string) => ({ params: Promise.resolve({ id }) })

async function direct(caller: U, otherId: string) {
  as(caller)
  return directRoute(json('POST', { userId: otherId }))
}

async function send(caller: U, conversationId: string, body = 'hello') {
  as(caller)
  return sendRoute(json('POST', { kind: 'TEXT', body }), ctx(conversationId))
}

async function legacyPost(caller: U, conversationId: string, body = 'hello') {
  as(caller)
  return legacySend(json('POST', { conversationId, body }))
}

async function legacyPut(caller: U, recipientIds: string[], body = 'hi') {
  as(caller)
  return legacyStart(json('PUT', { recipientIds, body }))
}

async function feedContents(caller: U): Promise<string[]> {
  as(caller)
  const res = await feedRoute()
  expect(res.status).toBe(200)
  return (await res.json()).posts.map((p: any) => p.content)
}

afterAll(async () => {
  await prisma.$disconnect()
})

describe('block helpers', () => {
  it('rejects self-block', async () => {
    const a = await makeUser('self')
    await expect(blockUser(a.id, a.id)).rejects.toThrow(/yourself/)
    expect(await prisma.block.count({ where: { blockerId: a.id } })).toBe(0)
  })

  it('block A->B is seen in both directions; blocking twice is idempotent; unblock restores', async () => {
    const a = await makeUser('h1a')
    const b = await makeUser('h1b')
    expect(await isBlockedEither(a.id, b.id)).toBe(false)

    await blockUser(a.id, b.id)
    await blockUser(a.id, b.id)
    expect(await prisma.block.count({ where: { blockerId: a.id, blockedId: b.id } })).toBe(1)
    expect(await isBlockedEither(a.id, b.id)).toBe(true)
    expect(await isBlockedEither(b.id, a.id)).toBe(true)

    await unblockUser(a.id, b.id)
    expect(await isBlockedEither(a.id, b.id)).toBe(false)
    expect(await isBlockedEither(b.id, a.id)).toBe(false)
  })

  it('unblock only removes the caller own block', async () => {
    const a = await makeUser('h2a')
    const b = await makeUser('h2b')
    await blockUser(a.id, b.id)
    await blockUser(b.id, a.id)
    await unblockUser(a.id, b.id)
    expect(await isBlockedEither(a.id, b.id)).toBe(true)
  })
})

describe('blockUser concurrency', () => {
  it('concurrent double-block does not throw and leaves exactly one row', async () => {
    const a = await makeUser('h3a')
    const b = await makeUser('h3b')
    await expect(Promise.all([blockUser(a.id, b.id), blockUser(a.id, b.id), blockUser(a.id, b.id)])).resolves.toBeDefined()
    expect(await prisma.block.count({ where: { blockerId: a.id, blockedId: b.id } })).toBe(1)
  })
})

describe('POST/DELETE /api/social/block', () => {
  it('401 signed out, 400 self-block or bad body, 404 unknown user', async () => {
    const a = await makeUser('r1a')
    const b = await makeUser('r1b')
    as(null)
    expect((await blockRoute(json('POST', { userId: b.id }))).status).toBe(401)
    expect((await unblockRoute(json('DELETE', { userId: b.id }))).status).toBe(401)

    as(a)
    expect((await blockRoute(json('POST', { userId: a.id }))).status).toBe(400)
    expect((await blockRoute(json('POST', {}))).status).toBe(400)
    expect((await unblockRoute(json('DELETE', { userId: a.id }))).status).toBe(400)
    expect((await blockRoute(json('POST', { userId: 'no-such-user' }))).status).toBe(404)
    expect(await prisma.block.count({ where: { blockerId: a.id } })).toBe(0)
  })

  it('blocks and unblocks', async () => {
    const a = await makeUser('r2a')
    const b = await makeUser('r2b')
    as(a)
    expect((await blockRoute(json('POST', { userId: b.id }))).status).toBe(200)
    expect(await isBlockedEither(a.id, b.id)).toBe(true)
    expect((await unblockRoute(json('DELETE', { userId: b.id }))).status).toBe(200)
    expect(await isBlockedEither(a.id, b.id)).toBe(false)
  })
})

describe('POST /api/conversations/direct', () => {
  it('401 signed out; 400 self; 404 unknown user', async () => {
    const a = await makeUser('d1a')
    as(null)
    expect((await directRoute(json('POST', { userId: a.id }))).status).toBe(401)
    expect((await direct(a, a.id)).status).toBe(400)
    expect((await direct(a, 'no-such-user')).status).toBe(404)
  })

  it('is idempotent and symmetric for a pair, with exactly two participants and no group', async () => {
    const a = await makeUser('d2a')
    const b = await makeUser('d2b')
    const first = await (await direct(a, b.id)).json()
    const second = await (await direct(a, b.id)).json()
    const reverse = await (await direct(b, a.id)).json()
    expect(first.conversationId).toBeTruthy()
    expect(second.conversationId).toBe(first.conversationId)
    expect(reverse.conversationId).toBe(first.conversationId)

    const convo = await prisma.conversation.findUniqueOrThrow({
      where: { id: first.conversationId },
      include: { participants: true },
    })
    expect(convo.groupId).toBeNull()
    expect(convo.participants.map((p) => p.userId).sort()).toEqual([a.id, b.id].sort())
  })

  it('does not reuse a small-group chat or another pair', async () => {
    const a = await makeUser('d3a')
    const b = await makeUser('d3b')
    const c = await makeUser('d3c')
    const trio = await prisma.conversation.create({
      data: { participants: { create: [{ userId: a.id }, { userId: b.id }, { userId: c.id }] } },
    })
    const { conversationId } = await (await direct(a, b.id)).json()
    expect(conversationId).not.toBe(trio.id)
  })

  it('concurrent calls converge on one conversation', async () => {
    const a = await makeUser('d4a')
    const b = await makeUser('d4b')
    const results = await Promise.all([direct(a, b.id), direct(a, b.id), direct(a, b.id)])
    const ids = await Promise.all(results.map(async (r) => (await r.json()).conversationId))
    expect(new Set(ids).size).toBe(1)
  })

  it('is refused (404) when blocked in either direction', async () => {
    const a = await makeUser('d5a')
    const b = await makeUser('d5b')
    await blockUser(a.id, b.id)
    expect((await direct(a, b.id)).status).toBe(404)
    expect((await direct(b, a.id)).status).toBe(404)
    await unblockUser(a.id, b.id)
    expect((await direct(a, b.id)).status).toBe(200)
  })
})

describe('1:1 send enforcement', () => {
  it('refuses a send between a blocked pair in both directions; unblock restores', async () => {
    const a = await makeUser('s1a')
    const b = await makeUser('s1b')
    const { conversationId } = await (await direct(a, b.id)).json()
    expect((await send(a, conversationId, 'before')).status).toBe(201)

    await blockUser(a.id, b.id)
    const count = () => prisma.message.count({ where: { conversationId } })
    const before = await count()
    expect((await send(a, conversationId, 'blocker sends')).status).toBe(404)
    expect((await send(b, conversationId, 'blocked sends')).status).toBe(404)
    expect(await count()).toBe(before)

    await unblockUser(a.id, b.id)
    expect((await send(b, conversationId, 'after')).status).toBe(201)
    expect(await count()).toBe(before + 1)
  })

  it('group conversations are unaffected by a block between two members', async () => {
    const a = await makeUser('s2a')
    const b = await makeUser('s2b')
    const group = await prisma.group.create({
      data: {
        name: `Block group ${randomBytes(3).toString('hex')}`,
        createdByUserId: a.id,
        inviteCode: randomBytes(6).toString('base64url'),
        memberships: { create: [{ userId: a.id, role: 'OWNER' }, { userId: b.id, role: 'MEMBER' }] },
      },
    })
    const conversationId = await ensureGroupConversation(group.id)
    await blockUser(a.id, b.id)
    expect((await send(a, conversationId, 'in group')).status).toBe(201)
    expect((await send(b, conversationId, 'in group too')).status).toBe(201)
  })
})

describe('legacy /api/friends/chat enforcement', () => {
  it('POST creates no message for a blocked pair in either direction; unblock restores', async () => {
    const a = await makeUser('l1a')
    const b = await makeUser('l1b')
    const { conversationId } = await (await direct(a, b.id)).json()
    expect((await legacyPost(a, conversationId, 'before')).status).toBe(201)

    await blockUser(a.id, b.id)
    const count = () => prisma.message.count({ where: { conversationId } })
    const before = await count()
    expect((await legacyPost(a, conversationId, 'blocker sends')).status).toBe(404)
    expect((await legacyPost(b, conversationId, 'blocked sends')).status).toBe(404)
    expect(await count()).toBe(before)

    await unblockUser(a.id, b.id)
    expect((await legacyPost(b, conversationId, 'after')).status).toBe(201)
    expect(await count()).toBe(before + 1)
  })

  it('POST still works in a group conversation between blocked members', async () => {
    const a = await makeUser('l2a')
    const b = await makeUser('l2b')
    const c = await makeUser('l2c')
    const trio = await prisma.conversation.create({
      data: { participants: { create: [{ userId: a.id }, { userId: b.id }, { userId: c.id }] } },
    })
    await blockUser(a.id, b.id)
    expect((await legacyPost(a, trio.id, 'small group')).status).toBe(201)
    expect((await legacyPost(b, trio.id, 'small group too')).status).toBe(201)
  })

  it('PUT to a blocked recipient creates no conversation and no message, both directions', async () => {
    const a = await makeUser('l3a')
    const b = await makeUser('l3b')
    await blockUser(a.id, b.id)
    const counts = async () => [
      await prisma.conversation.count({ where: { participants: { some: { userId: { in: [a.id, b.id] } } } } }),
      await prisma.message.count({ where: { senderId: { in: [a.id, b.id] } } }),
    ]
    const before = await counts()
    expect((await legacyPut(a, [b.id])).status).toBe(404)
    expect((await legacyPut(b, [a.id])).status).toBe(404)
    expect(await counts()).toEqual(before)
  })

  it('PUT multi-recipient rejects the whole start when any recipient is blocked', async () => {
    const a = await makeUser('l4a')
    const b = await makeUser('l4b')
    const c = await makeUser('l4c')
    await blockUser(b.id, a.id)
    const counts = async () => [
      await prisma.conversation.count({ where: { participants: { some: { userId: { in: [a.id, b.id, c.id] } } } } }),
      await prisma.message.count({ where: { senderId: a.id } }),
    ]
    const before = await counts()
    expect((await legacyPut(a, [c.id, b.id])).status).toBe(404)
    expect(await counts()).toEqual(before)
  })

  it('PUT works for non-blocked 1:1 and multi-recipient starts', async () => {
    const a = await makeUser('l5a')
    const b = await makeUser('l5b')
    const c = await makeUser('l5c')
    const one = await legacyPut(a, [b.id])
    expect(one.status).toBe(201)
    const oneConvo = (await one.json()).conversation
    expect(await prisma.message.count({ where: { conversationId: oneConvo.id } })).toBe(1)
    const many = await legacyPut(a, [b.id, c.id])
    expect(many.status).toBe(201)
    const manyConvo = (await many.json()).conversation
    expect(await prisma.conversationParticipant.count({ where: { conversationId: manyConvo.id } })).toBe(3)
  })
})

describe('friend feed', () => {
  async function post(authorId: string, content: string, extra: Record<string, unknown> = {}) {
    return prisma.friendPost.create({
      data: { authorId, content, moderationStatus: 'APPROVED', ...extra },
    })
  }

  it('excludes a blocked user posts both ways; unblock restores', async () => {
    const a = await makeUser('f1a')
    const b = await makeUser('f1b')
    const c = await makeUser('f1c')
    await prisma.follow.createMany({
      data: [
        { followerId: a.id, followingId: b.id },
        { followerId: a.id, followingId: c.id },
        { followerId: b.id, followingId: a.id },
      ],
    })
    await post(a.id, `a-post-${run}`)
    await post(b.id, `b-post-${run}`)
    await post(c.id, `c-post-${run}`)

    expect(await feedContents(a)).toEqual(expect.arrayContaining([`a-post-${run}`, `b-post-${run}`, `c-post-${run}`]))

    // a blocks b: neither sees the other's posts.
    await blockUser(a.id, b.id)
    const aFeed = await feedContents(a)
    expect(aFeed).not.toContain(`b-post-${run}`)
    expect(aFeed).toEqual(expect.arrayContaining([`a-post-${run}`, `c-post-${run}`]))
    const bFeed = await feedContents(b)
    expect(bFeed).not.toContain(`a-post-${run}`)
    expect(bFeed).toContain(`b-post-${run}`)

    // Reverse direction only: b blocks a.
    await unblockUser(a.id, b.id)
    await blockUser(b.id, a.id)
    expect(await feedContents(a)).not.toContain(`b-post-${run}`)
    expect(await feedContents(b)).not.toContain(`a-post-${run}`)

    await unblockUser(b.id, a.id)
    expect(await feedContents(a)).toContain(`b-post-${run}`)
    expect(await feedContents(b)).toContain(`a-post-${run}`)
  })

  it('hides a repost of a blocked user post', async () => {
    const a = await makeUser('f2a')
    const b = await makeUser('f2b')
    const c = await makeUser('f2c')
    await prisma.follow.createMany({
      data: [
        { followerId: a.id, followingId: b.id },
        { followerId: a.id, followingId: c.id },
      ],
    })
    const original = await post(b.id, `orig-${run}`)
    await post(c.id, `repost-${run}`, { repostOfId: original.id })
    expect(await feedContents(a)).toContain(`repost-${run}`)
    await blockUser(a.id, b.id)
    expect(await feedContents(a)).not.toContain(`repost-${run}`)
  })
})

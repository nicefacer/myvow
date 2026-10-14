/**
 * @jest-environment node
 */

/**
 * Slice 15b: user-level block enforced on the coach/messages 1:1 send path
 * (POST into an existing conversation, PUT to start one), against a real
 * Postgres. Assertions are on DB row counts, not just status codes.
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
const { blockUser } = require('@/lib/social/block') as typeof import('@/lib/social/block')
const { POST: coachSend, PUT: coachStart } = require('@/app/api/coach/messages/route') as typeof import('@/app/api/coach/messages/route')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

type U = { id: string; email: string }

async function makeUser(tag: string): Promise<U> {
  return prisma.user.create({
    data: { email: `cmblock-${tag}-${run}@example.test`, firstName: 'C', lastName: tag, role: 'MEMBER' },
    select: { id: true, email: true },
  })
}

function as(user: U | null) {
  currentSession = user ? { user: { id: user.id, email: user.email } } : null
}

const json = (method: string, body: unknown) =>
  new Request('http://localhost/x', { method, body: JSON.stringify(body) }) as any

async function post(caller: U, conversationId: string, body = 'hello') {
  as(caller)
  return coachSend(json('POST', { conversationId, body }))
}

async function put(caller: U, recipientId: string, body = 'hi') {
  as(caller)
  return coachStart(json('PUT', { recipientId, body }))
}

/** A pre-existing 1:1 conversation (as if created before the block). */
async function makeConversation(a: U, b: U): Promise<string> {
  const c = await prisma.conversation.create({
    data: { participants: { create: [{ userId: a.id }, { userId: b.id }] } },
    select: { id: true },
  })
  return c.id
}

const messageCount = (conversationId: string) => prisma.message.count({ where: { conversationId } })

const conversationCountFor = (a: U, b: U) =>
  prisma.conversation.count({
    where: {
      AND: [{ participants: { some: { userId: a.id } } }, { participants: { some: { userId: b.id } } }],
    },
  })

afterAll(async () => {
  await prisma.$disconnect()
})

describe('coach/messages POST respects user-level block', () => {
  it('refuses a send in both directions when the pair is blocked and writes no message', async () => {
    const a = await makeUser('post-a')
    const b = await makeUser('post-b')
    const convId = await makeConversation(a, b)

    const ok = await post(a, convId, 'before block')
    expect(ok.status).toBe(201)
    expect(await messageCount(convId)).toBe(1)

    await blockUser(a.id, b.id)

    const fromBlocker = await post(a, convId, 'blocker sends')
    expect(fromBlocker.status).toBe(404)
    const fromBlocked = await post(b, convId, 'blocked sends')
    expect(fromBlocked.status).toBe(404)

    expect(await messageCount(convId)).toBe(1)
  })

  it('returns the same body as the not-a-member 404 (no oracle)', async () => {
    const a = await makeUser('oracle-a')
    const b = await makeUser('oracle-b')
    const outsider = await makeUser('oracle-c')
    const convId = await makeConversation(a, b)
    await blockUser(a.id, b.id)

    const blocked = await post(b, convId)
    const notMember = await post(outsider, convId)
    expect(blocked.status).toBe(404)
    expect(notMember.status).toBe(404)
    expect(await blocked.json()).toEqual(await notMember.json())
  })

  it('still works for a non-blocked pair, and for a pair where a third party is blocked', async () => {
    const a = await makeUser('fine-a')
    const b = await makeUser('fine-b')
    const c = await makeUser('fine-c')
    await blockUser(a.id, c.id)
    const convId = await makeConversation(a, b)

    expect((await post(a, convId, 'one')).status).toBe(201)
    expect((await post(b, convId, 'two')).status).toBe(201)
    expect(await messageCount(convId)).toBe(2)
  })

  it('leaves a 3-party conversation exempt from the 1:1 block', async () => {
    const a = await makeUser('tri-a')
    const b = await makeUser('tri-b')
    const c = await makeUser('tri-c')
    const conv = await prisma.conversation.create({
      data: { participants: { create: [{ userId: a.id }, { userId: b.id }, { userId: c.id }] } },
      select: { id: true },
    })
    await blockUser(a.id, b.id)

    expect((await post(a, conv.id)).status).toBe(201)
    expect(await messageCount(conv.id)).toBe(1)
  })
})

describe('coach/messages PUT respects user-level block', () => {
  it('refuses to start a conversation with a blocked recipient (either direction) and creates nothing', async () => {
    const a = await makeUser('put-a')
    const b = await makeUser('put-b')
    await blockUser(a.id, b.id)

    const fromBlocker = await put(a, b.id)
    expect(fromBlocker.status).toBe(404)
    const fromBlocked = await put(b, a.id)
    expect(fromBlocked.status).toBe(404)

    expect(await conversationCountFor(a, b)).toBe(0)
    expect(await prisma.message.count({ where: { senderId: { in: [a.id, b.id] } } })).toBe(0)
  })

  it('gives the blocked-recipient 404 the same shape as a missing recipient', async () => {
    const a = await makeUser('putshape-a')
    const b = await makeUser('putshape-b')
    await blockUser(b.id, a.id)

    const blocked = await put(a, b.id)
    const missing = await put(a, `no-such-user-${run}`)
    expect(blocked.status).toBe(404)
    expect(missing.status).toBe(404)
    expect(await blocked.json()).toEqual(await missing.json())
  })

  it('still starts a conversation for a non-blocked pair', async () => {
    const a = await makeUser('putok-a')
    const b = await makeUser('putok-b')

    const res = await put(a, b.id, 'hello there')
    expect(res.status).toBe(201)
    expect(await conversationCountFor(a, b)).toBe(1)
    expect(await prisma.message.count({ where: { senderId: a.id, body: 'hello there' } })).toBe(1)
  })
})

/**
 * @jest-environment node
 */

/**
 * Response time is only real if the route a coach ACTUALLY replies through
 * records it. A buyer writes through the storefront chat; the coach answers from
 * her inbox (POST /api/coach/messages). These tests drive that whole path.
 * Run `npm run test:db:reset` first.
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

const getServerSession = jest.fn()
jest.mock('next-auth', () => ({ getServerSession: (...a: unknown[]) => getServerSession(...a) }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))

/* eslint-disable @typescript-eslint/no-require-imports */
const { NextRequest } = require('next/server') as typeof import('next/server')
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const chat = require('@/app/api/coach/chat/[handle]/route') as typeof import('@/app/api/coach/chat/[handle]/route')
const inbox = require('@/app/api/coach/messages/route') as typeof import('@/app/api/coach/messages/route')
const { coachResponseMinutes } = require('@/lib/presence/response-time') as typeof import('@/lib/presence/response-time')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0

let coachUserId: string
let coachHandle: string

function actAs(userId: string) {
  getServerSession.mockResolvedValue({ user: { id: userId } })
}
async function makeUser(role: 'COACH' | 'MEMBER') {
  n += 1
  const user = await prisma.user.create({
    data: { email: `cmt-${n}-${run}@example.test`, firstName: 'U', lastName: `N${n}`, role },
    select: { id: true },
  })
  return user.id
}
function ctx(handle: string) {
  return { params: Promise.resolve({ handle }) } as unknown as Parameters<typeof chat.POST>[1]
}
function chatReq(body: string): Request {
  return new Request('http://coach.localhost/api/coach/chat/x', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ body }),
  })
}
function inboxReq(conversationId: string, body: string): InstanceType<typeof NextRequest> {
  return new NextRequest('http://coach.localhost/api/coach/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.0.0.${n}` },
    body: JSON.stringify({ conversationId, body }),
  })
}
/** A buyer writes through the storefront; returns the thread. */
async function buyerEnquires(buyerId: string, text = 'hello'): Promise<string> {
  actAs(buyerId)
  const res = await chat.POST(chatReq(text), ctx(coachHandle))
  expect(res.status).toBe(201)
  return (await res.json()).conversationId as string
}
function timing(conversationId: string) {
  return prisma.conversation.findUniqueOrThrow({
    where: { id: conversationId },
    select: { firstInboundAt: true, firstReplyAt: true },
  })
}

beforeEach(async () => {
  coachUserId = await makeUser('COACH')
  coachHandle = `cmt-${n}-${run}`
  await prisma.coachProfile.create({
    data: { userId: coachUserId, handle: coachHandle, displayName: 'Coach', title: 'T', about: 'a', isPublished: true },
  })
  getServerSession.mockReset()
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('POST /api/coach/messages records response time', () => {
  it('REGRESSION: the coach replying from her inbox stamps firstReplyAt', async () => {
    const convoId = await buyerEnquires(await makeUser('MEMBER'))
    expect((await timing(convoId)).firstReplyAt).toBeNull()

    actAs(coachUserId)
    const res = await inbox.POST(inboxReq(convoId, 'Yes, I do.'))
    expect(res.status).toBe(201)
    const after = await timing(convoId)
    expect(after.firstReplyAt).not.toBeNull()
    expect(after.firstInboundAt).not.toBeNull()
  })

  it('a second inbox reply does not move firstReplyAt', async () => {
    const convoId = await buyerEnquires(await makeUser('MEMBER'))
    actAs(coachUserId)
    await inbox.POST(inboxReq(convoId, 'first reply'))
    const first = (await timing(convoId)).firstReplyAt
    expect(first).not.toBeNull()
    await new Promise((r) => setTimeout(r, 15))
    await inbox.POST(inboxReq(convoId, 'second reply'))
    expect((await timing(convoId)).firstReplyAt).toEqual(first)
  })

  it('a reply from the non-coach party in a thread between two members stamps no reply', async () => {
    const a = await makeUser('MEMBER')
    const b = await makeUser('MEMBER')
    const convo = await prisma.conversation.create({
      data: {
        participants: { create: [{ userId: a }, { userId: b }] },
        messages: { create: [{ senderId: a, body: 'hi' }] },
      },
      select: { id: true },
    })
    actAs(b)
    const res = await inbox.POST(inboxReq(convo.id, 'hi back'))
    expect(res.status).toBe(201)
    expect((await timing(convo.id)).firstReplyAt).toBeNull()
  })

  it('END TO END: three answered threads give the coach a response time', async () => {
    expect(await coachResponseMinutes(coachUserId)).toBeNull()
    for (let i = 0; i < 3; i += 1) {
      const convoId = await buyerEnquires(await makeUser('MEMBER'), `question ${i}`)
      actAs(coachUserId)
      expect((await inbox.POST(inboxReq(convoId, `answer ${i}`))).status).toBe(201)
    }
    const minutes = await coachResponseMinutes(coachUserId)
    expect(typeof minutes).toBe('number')
  })
})

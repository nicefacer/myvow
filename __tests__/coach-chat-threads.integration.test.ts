/**
 * @jest-environment node
 */

/**
 * The storefront chat data layer: the newest-N window, who counts as the coach
 * side of a thread, and the error openThread raises for a caller bug.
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

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const { listThreadMessages, ownsCoachProfile, postMessage, openThread } =
  require('@/lib/coach-chat/threads') as typeof import('@/lib/coach-chat/threads')
const { HttpError } = require('@/lib/course-builder/http') as typeof import('@/lib/course-builder/http')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0

async function makeUser(): Promise<string> {
  n += 1
  const u = await prisma.user.create({
    data: { email: `cthr-${n}-${run}@example.test`, firstName: 'T', lastName: `U${n}` },
    select: { id: true },
  })
  return u.id
}
async function makeProfile(userId: string, isPublished: boolean): Promise<string> {
  n += 1
  const handle = `cthr-${n}-${run}`
  await prisma.coachProfile.create({
    data: { userId, handle, displayName: `Coach ${n}`, title: 'T', about: 'a', isPublished },
  })
  return handle
}
async function makeThread(a: string, b: string): Promise<string> {
  const c = await prisma.conversation.create({
    data: { participants: { create: [{ userId: a }, { userId: b }] } },
    select: { id: true },
  })
  return c.id
}

afterAll(async () => {
  await prisma.$disconnect()
})

describe('listThreadMessages', () => {
  it('REGRESSION: returns the NEWEST take messages, still oldest-first', async () => {
    // An ascending query returned the oldest `take`, so once a thread passed the
    // cap every later coach reply was invisible, with no error.
    const buyer = await makeUser()
    const coach = await makeUser()
    const conversationId = await makeThread(buyer, coach)
    const base = Date.UTC(2026, 9, 12, 10, 0, 0)
    for (let i = 1; i <= 7; i += 1) {
      await prisma.message.create({
        data: {
          conversationId,
          senderId: i % 2 === 0 ? coach : buyer,
          body: `m${i}`,
          createdAt: new Date(base + i * 60_000),
        },
      })
    }
    const got = await listThreadMessages(conversationId, buyer, 3)
    expect(got?.map((m) => m.body)).toEqual(['m5', 'm6', 'm7'])
  })

  it('returns everything, oldest first, when the thread is under the cap', async () => {
    const buyer = await makeUser()
    const coach = await makeUser()
    const conversationId = await makeThread(buyer, coach)
    const base = Date.UTC(2026, 9, 12, 10, 0, 0)
    for (let i = 1; i <= 3; i += 1) {
      await prisma.message.create({
        data: { conversationId, senderId: buyer, body: `m${i}`, createdAt: new Date(base + i * 60_000) },
      })
    }
    const got = await listThreadMessages(conversationId, buyer)
    expect(got?.map((m) => m.body)).toEqual(['m1', 'm2', 'm3'])
  })

  it('keeps a stable order for messages sharing a createdAt', async () => {
    const buyer = await makeUser()
    const coach = await makeUser()
    const conversationId = await makeThread(buyer, coach)
    const at = new Date(Date.UTC(2026, 9, 12, 10, 0, 0))
    for (const body of ['a', 'b', 'c', 'd']) {
      await prisma.message.create({ data: { conversationId, senderId: buyer, body, createdAt: at } })
    }
    const first = await listThreadMessages(conversationId, buyer, 3)
    const second = await listThreadMessages(conversationId, buyer, 3)
    expect(first?.length).toBe(3)
    expect(first?.map((m) => m.id)).toEqual(second?.map((m) => m.id))
  })

  it('is null for a viewer who is not a participant', async () => {
    const buyer = await makeUser()
    const coach = await makeUser()
    const stranger = await makeUser()
    const conversationId = await makeThread(buyer, coach)
    expect(await listThreadMessages(conversationId, stranger)).toBeNull()
  })
})

describe('ownsCoachProfile', () => {
  it('is true for a PUBLISHED profile', async () => {
    const userId = await makeUser()
    await makeProfile(userId, true)
    expect(await prisma.$transaction((tx) => ownsCoachProfile(tx, userId))).toBe(true)
  })

  it('REGRESSION: is false for a DRAFT profile, which is not a public storefront', async () => {
    const userId = await makeUser()
    await makeProfile(userId, false)
    expect(await prisma.$transaction((tx) => ownsCoachProfile(tx, userId))).toBe(false)
  })

  it('is false for a user with no profile', async () => {
    const userId = await makeUser()
    expect(await prisma.$transaction((tx) => ownsCoachProfile(tx, userId))).toBe(false)
  })
})

describe('postMessage timing', () => {
  it('REGRESSION: a DRAFT-profile member enquiring on a coach is a buyer, so firstInboundAt is stamped', async () => {
    // Slice 22a gives every approved coach a DRAFT profile. When one of them
    // enquires on another coach's storefront, the thread must still be measured.
    const enquirer = await makeUser()
    await makeProfile(enquirer, false)
    const coach = await makeUser()
    await makeProfile(coach, true)
    const conversationId = await makeThread(enquirer, coach)

    const sent = await postMessage({ conversationId, senderUserId: enquirer, body: 'hello' })
    expect(sent).not.toBeNull()
    const row = await prisma.conversation.findUnique({
      where: { id: conversationId },
      select: { firstInboundAt: true, firstReplyAt: true },
    })
    expect(row?.firstInboundAt).not.toBeNull()
    expect(row?.firstReplyAt).toBeNull()
  })
})

describe('openThread', () => {
  it('REGRESSION: a self-thread is an HttpError(400) that handle() maps, not a bare 500', async () => {
    const coach = await makeUser()
    const handle = await makeProfile(coach, true)
    const err = await openThread(coach, handle).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(HttpError)
    expect((err as InstanceType<typeof HttpError>).status).toBe(400)
  })

  it('is null for an unpublished coach', async () => {
    const coach = await makeUser()
    const handle = await makeProfile(coach, false)
    const buyer = await makeUser()
    expect(await openThread(buyer, handle)).toBeNull()
  })
})

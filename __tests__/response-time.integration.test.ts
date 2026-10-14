/**
 * @jest-environment node
 */

/**
 * Response time: both thread timestamps are write-once, and the coach figure
 * is a median withheld below a floor.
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
const { recordThreadTiming, coachResponseMinutes, RESPONSE_TIME_SAMPLE_LIMIT } =
  require('@/lib/presence/response-time') as typeof import('@/lib/presence/response-time')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0
async function makeUser(): Promise<string> {
  n += 1
  const u = await prisma.user.create({
    data: { email: `rt-${n}-${run}@test.invalid`, firstName: 'R', lastName: `U${n}` },
    select: { id: true },
  })
  return u.id
}

/** A two-person thread: a fresh buyer and the given (or a fresh) coach. */
async function makeThread(coachUserId?: string): Promise<{ conversationId: string }> {
  const coach = coachUserId ?? (await makeUser())
  const buyer = await makeUser()
  const conversation = await prisma.conversation.create({
    data: {
      participants: { create: [{ userId: coach }, { userId: buyer }] },
    },
    select: { id: true },
  })
  return { conversationId: conversation.id }
}

afterAll(async () => {
  await prisma.$disconnect()
})

describe('recordThreadTiming', () => {
  it('stamps the first inbound message and the coach first reply', async () => {
    const { conversationId } = await makeThread()
    const t0 = new Date('2026-10-12T10:00:00Z')
    const t1 = new Date('2026-10-12T10:30:00Z')
    await prisma.$transaction((tx) => recordThreadTiming(tx, conversationId, false, t0))
    await prisma.$transaction((tx) => recordThreadTiming(tx, conversationId, true, t1))

    const row = await prisma.conversation.findUnique({
      where: { id: conversationId },
      select: { firstInboundAt: true, firstReplyAt: true },
    })
    expect(row?.firstInboundAt?.toISOString()).toBe(t0.toISOString())
    expect(row?.firstReplyAt?.toISOString()).toBe(t1.toISOString())
  })

  it('REGRESSION: a second inbound message does not move firstInboundAt', async () => {
    const { conversationId } = await makeThread()
    const t0 = new Date('2026-10-12T10:00:00Z')
    await prisma.$transaction((tx) => recordThreadTiming(tx, conversationId, false, t0))
    await prisma.$transaction((tx) =>
      recordThreadTiming(tx, conversationId, false, new Date('2026-10-12T11:00:00Z'))
    )
    const row = await prisma.conversation.findUnique({
      where: { id: conversationId },
      select: { firstInboundAt: true },
    })
    expect(row?.firstInboundAt?.toISOString()).toBe(t0.toISOString())
  })

  it('REGRESSION: a second coach reply does not move firstReplyAt', async () => {
    // Without this the metric silently becomes "most recent reply".
    const { conversationId } = await makeThread()
    await prisma.$transaction((tx) =>
      recordThreadTiming(tx, conversationId, false, new Date('2026-10-12T10:00:00Z'))
    )
    const t1 = new Date('2026-10-12T10:30:00Z')
    await prisma.$transaction((tx) => recordThreadTiming(tx, conversationId, true, t1))
    await prisma.$transaction((tx) =>
      recordThreadTiming(tx, conversationId, true, new Date('2026-10-12T18:00:00Z'))
    )
    const row = await prisma.conversation.findUnique({
      where: { id: conversationId },
      select: { firstReplyAt: true },
    })
    expect(row?.firstReplyAt?.toISOString()).toBe(t1.toISOString())
  })

  it('REGRESSION: a coach message before any inbound one does not count as a reply', async () => {
    const { conversationId } = await makeThread()
    await prisma.$transaction((tx) =>
      recordThreadTiming(tx, conversationId, true, new Date('2026-10-12T10:00:00Z'))
    )
    const row = await prisma.conversation.findUnique({
      where: { id: conversationId },
      select: { firstReplyAt: true, firstInboundAt: true },
    })
    expect(row?.firstInboundAt).toBeNull()
    expect(row?.firstReplyAt).toBeNull()
  })
})

describe('coachResponseMinutes', () => {
  it('withholds below the floor and reports above it', async () => {
    const coachUserId = await makeUser()
    expect(await coachResponseMinutes(coachUserId)).toBeNull()

    // Three answered threads, 10 / 20 / 30 minutes.
    for (const minutes of [10, 20, 30]) {
      const { conversationId } = await makeThread(coachUserId)
      const t0 = new Date('2026-10-12T10:00:00Z')
      await prisma.$transaction((tx) => recordThreadTiming(tx, conversationId, false, t0))
      await prisma.$transaction((tx) =>
        recordThreadTiming(tx, conversationId, true, new Date(t0.getTime() + minutes * 60_000))
      )
    }
    expect(await coachResponseMinutes(coachUserId)).toBe(20)
  })

  it('ignores a thread that was never answered', async () => {
    const coachUserId = await makeUser()
    for (const minutes of [10, 20, 30]) {
      const { conversationId } = await makeThread(coachUserId)
      const t0 = new Date('2026-10-12T10:00:00Z')
      await prisma.$transaction((tx) => recordThreadTiming(tx, conversationId, false, t0))
      await prisma.$transaction((tx) =>
        recordThreadTiming(tx, conversationId, true, new Date(t0.getTime() + minutes * 60_000))
      )
    }
    const { conversationId } = await makeThread(coachUserId)
    await prisma.$transaction((tx) =>
      recordThreadTiming(tx, conversationId, false, new Date('2026-10-12T10:00:00Z'))
    )
    // Still the median of the three answered ones.
    expect(await coachResponseMinutes(coachUserId)).toBe(20)
  })

  it('REGRESSION: a group conversation never enters the median', async () => {
    // A group thread can be stamped (the inbox reply route exempts groups from
    // its block check), but its latency is not a buyer waiting on a coach and
    // this number is PUBLIC.
    const coachUserId = await makeUser()
    for (const minutes of [10, 20, 30]) {
      const { conversationId } = await makeThread(coachUserId)
      const t0 = new Date('2026-10-12T10:00:00Z')
      await prisma.$transaction((tx) => recordThreadTiming(tx, conversationId, false, t0))
      await prisma.$transaction((tx) =>
        recordThreadTiming(tx, conversationId, true, new Date(t0.getTime() + minutes * 60_000))
      )
    }
    // Three slow group threads that would drag the median to hours if counted.
    for (const minutes of [600, 700, 800]) {
      const group = await prisma.group.create({
        data: { name: 'G', createdByUserId: coachUserId, inviteCode: `rt-${run}-${minutes}` },
        select: { id: true },
      })
      const convo = await prisma.conversation.create({
        data: { groupId: group.id, participants: { create: [{ userId: coachUserId }, { userId: await makeUser() }] } },
        select: { id: true },
      })
      const t0 = new Date('2026-10-12T10:00:00Z')
      await prisma.$transaction((tx) => recordThreadTiming(tx, convo.id, false, t0))
      await prisma.$transaction((tx) =>
        recordThreadTiming(tx, convo.id, true, new Date(t0.getTime() + minutes * 60_000))
      )
    }
    expect(await coachResponseMinutes(coachUserId)).toBe(20)
  })

  it('draws the median from the most recent answered threads only', async () => {
    // Bounded read: the oldest answered threads fall outside the window.
    const coachUserId = await makeUser()
    const stamp = async (minutes: number, repliedAt: Date) => {
      const { conversationId } = await makeThread(coachUserId)
      const asked = new Date(repliedAt.getTime() - minutes * 60_000)
      await prisma.conversation.update({
        where: { id: conversationId },
        data: { firstInboundAt: asked, firstReplyAt: repliedAt },
      })
    }
    // RESPONSE_TIME_SAMPLE_LIMIT recent fast threads, then older very slow ones.
    const limit = RESPONSE_TIME_SAMPLE_LIMIT
    for (let i = 0; i < limit; i += 1) {
      await stamp(5, new Date(Date.UTC(2026, 9, 12, 12, 0, 0) + i * 1000))
    }
    for (let i = 0; i < 5; i += 1) {
      await stamp(9000, new Date(Date.UTC(2026, 0, 1, 12, 0, 0) + i * 1000))
    }
    expect(await coachResponseMinutes(coachUserId)).toBe(5)
  })
})

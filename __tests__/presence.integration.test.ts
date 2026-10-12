/**
 * @jest-environment node
 */

/**
 * Presence: online is derived from a heartbeat, never stored as a boolean.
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
const presence = require('@/lib/presence/presence') as typeof import('@/lib/presence/presence')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0
async function makeUser(): Promise<string> {
  n += 1
  const u = await prisma.user.create({
    data: { email: `pres-${n}-${run}@test.invalid`, firstName: 'P', lastName: `U${n}` },
    select: { id: true },
  })
  return u.id
}

afterAll(async () => {
  await prisma.$disconnect()
})

describe('isOnlineAt (pure)', () => {
  it('REGRESSION: a user with no presence row at all is offline, not online and not a throw', () => {
    // Every user is in this state until they next open a dashboard tab.
    expect(presence.isOnlineAt(null)).toBe(false)
    expect(presence.isOnlineAt(undefined)).toBe(false)
  })

  it('is online inside the window and offline once it lapses', () => {
    const now = new Date('2026-10-12T12:00:00Z')
    const inside = new Date(now.getTime() - (presence.PRESENCE_WINDOW_SECONDS - 5) * 1000)
    const lapsed = new Date(now.getTime() - (presence.PRESENCE_WINDOW_SECONDS + 5) * 1000)
    expect(presence.isOnlineAt(inside, now)).toBe(true)
    expect(presence.isOnlineAt(lapsed, now)).toBe(false)
  })

  it('REGRESSION: lapsing needs no job to have run', () => {
    // The whole reason online is derived rather than stored.
    const now = new Date('2026-10-12T12:00:00Z')
    const old = new Date('2020-01-01T00:00:00Z')
    expect(presence.isOnlineAt(old, now)).toBe(false)
  })
})

describe('touchPresence / isUserOnline', () => {
  it('a heartbeat makes the user online', async () => {
    const userId = await makeUser()
    expect(await presence.isUserOnline(userId)).toBe(false)
    await presence.touchPresence(userId)
    expect(await presence.isUserOnline(userId)).toBe(true)
  })

  it('REGRESSION: a second heartbeat updates rather than failing on the primary key', async () => {
    const userId = await makeUser()
    await presence.touchPresence(userId)
    await presence.touchPresence(userId)
    expect(await prisma.userPresence.count({ where: { userId } })).toBe(1)
  })

  it('a stale row reads offline', async () => {
    const userId = await makeUser()
    await presence.touchPresence(userId)
    await prisma.userPresence.update({
      where: { userId },
      data: { lastSeenAt: new Date(Date.now() - 86_400_000) },
    })
    expect(await presence.isUserOnline(userId)).toBe(false)
  })
})

describe('onlineSince (batch)', () => {
  it('reports each id, including ones with no row', async () => {
    const online = await makeUser()
    const never = await makeUser()
    await presence.touchPresence(online)
    const map = await presence.onlineSince([online, never])
    expect(map.get(online)).toBe(true)
    expect(map.get(never)).toBe(false)
  })

  it('an empty list does not query and returns an empty map', async () => {
    const map = await presence.onlineSince([])
    expect(map.size).toBe(0)
  })
})

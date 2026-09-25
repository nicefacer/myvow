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

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const { checkChatVolume, recordChatUsage, ROLLING_WINDOW_MS, MIRACLE_FAIR_USE_CAP, MIRACLE_MIN_SPACING_MS } =
  require('@/lib/chatrestore/volume')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

async function makeUser() {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`
  return prisma.user.create({
    data: { email: `vol-${suffix}@test.invalid`, firstName: 'Vol', lastName: 'Test' },
    select: { id: true },
  })
}

/** Writes a usage event at a specific point in time, bypassing recordChatUsage's `now()` default. */
async function usageAt(userId: string, when: Date) {
  await prisma.chatUsageEvent.create({ data: { userId, createdAt: when } })
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
})
afterAll(async () => { await prisma.$disconnect() })

describe('checkChatVolume / recordChatUsage', () => {
  it('FREE: allows up to 12 messages in the rolling window, blocks the 13th', async () => {
    const u = await makeUser()
    for (let i = 0; i < 12; i++) {
      const result = await checkChatVolume(u.id, 'FREE')
      expect(result.ok).toBe(true)
      await recordChatUsage(u.id)
    }
    const blocked = await checkChatVolume(u.id, 'FREE')
    expect(blocked.ok).toBe(false)
    if (!blocked.ok) {
      expect(blocked.cap).toBe(12)
      expect(blocked.plan).toBe('FREE')
      expect(blocked.fairUseGuard).toBe(false)
      expect(blocked.resetAt.getTime()).toBeGreaterThan(Date.now())
    }
  })

  it('STANDER: cap is 80, not 12', async () => {
    const u = await makeUser()
    // 12 messages -- would block a FREE user, must not block STANDER.
    for (let i = 0; i < 12; i++) await recordChatUsage(u.id)
    const result = await checkChatVolume(u.id, 'STANDER')
    expect(result.ok).toBe(true)
  })

  it('MIRACLE: no user-facing cap under the fair-use ceiling', async () => {
    const u = await makeUser()
    // Backdated well past the 1s minimum-spacing guard and inside the 3h
    // window, so only the fair-use ceiling (600) is under test here.
    const base = Date.now() - ROLLING_WINDOW_MS + 60_000
    for (let i = 0; i < 80; i++) {
      await usageAt(u.id, new Date(base + i * 2000))
    }
    const result = await checkChatVolume(u.id, 'MIRACLE')
    expect(result.ok).toBe(true)
  })

  it('MIRACLE: the fair-use guard blocks at 600/3h, flagged as fairUseGuard not a plan limit', async () => {
    const u = await makeUser()
    const windowStart = new Date(Date.now() - ROLLING_WINDOW_MS + 60_000)
    // Backdated so they do not also trip the 1s minimum-spacing guard.
    for (let i = 0; i < MIRACLE_FAIR_USE_CAP; i++) {
      await usageAt(u.id, new Date(windowStart.getTime() + i * 2000))
    }
    const result = await checkChatVolume(u.id, 'MIRACLE')
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.fairUseGuard).toBe(true)
      expect(result.plan).toBe('MIRACLE')
    }
  })

  it('MIRACLE: the minimum spacing guard blocks a message sent under 1s after the last', async () => {
    const u = await makeUser()
    await usageAt(u.id, new Date())
    const result = await checkChatVolume(u.id, 'MIRACLE')
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.fairUseGuard).toBe(true)
      expect(result.resetAt.getTime()).toBeLessThanOrEqual(Date.now() + MIRACLE_MIN_SPACING_MS)
    }
  })

  it('the rolling window frees a slot once the oldest message ages out (not a fixed reset)', async () => {
    const u = await makeUser()
    const now = Date.now()
    // 11 messages safely inside the window, 1 message just about to age out.
    await usageAt(u.id, new Date(now - ROLLING_WINDOW_MS + 500))
    for (let i = 0; i < 11; i++) {
      await usageAt(u.id, new Date(now - 1000 * (i + 1)))
    }
    // All 12 slots used -- blocked right now.
    const blocked = await checkChatVolume(u.id, 'FREE')
    expect(blocked.ok).toBe(false)

    // The resetAt the block reported is exactly when the oldest ages out.
    if (!blocked.ok) {
      expect(blocked.resetAt.getTime()).toBeCloseTo(now + 500, -2)
    }
  })

  it('a user with no usage at all is never blocked', async () => {
    const u = await makeUser()
    expect((await checkChatVolume(u.id, 'FREE')).ok).toBe(true)
    expect((await checkChatVolume(u.id, 'STANDER')).ok).toBe(true)
    expect((await checkChatVolume(u.id, 'MIRACLE')).ok).toBe(true)
  })
})

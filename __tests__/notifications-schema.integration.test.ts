/**
 * @jest-environment node
 */

/**
 * Notification schema constraints, against a real Postgres: one preference row
 * per (user, category), one push subscription per endpoint, and a category on
 * every notification (defaulting to "system"). No teardown, per the other
 * integration suites; rows are keyed by a per-run suffix.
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

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()
const RUN = Date.now()

async function user(label: string): Promise<{ id: string }> {
  return prisma.user.create({
    data: {
      email: `notif-schema-${label}-${RUN}@test.invalid`,
      firstName: 'Fixture',
      lastName: 'Person',
    },
    select: { id: true },
  })
}

afterAll(async () => {
  await prisma.$disconnect()
})

describe('NotificationPreference', () => {
  it('is unique per (userId, category)', async () => {
    const u = await user('pref')
    await prisma.notificationPreference.create({
      data: { userId: u.id, category: 'billing', email: false },
    })
    await expect(
      prisma.notificationPreference.create({
        data: { userId: u.id, category: 'billing', email: true },
      })
    ).rejects.toMatchObject({ code: 'P2002' })

    // Another category for the same user is fine, with the declared defaults.
    const other = await prisma.notificationPreference.create({
      data: { userId: u.id, category: 'chat' },
    })
    expect(other.email).toBe(true)
    expect(other.push).toBe(false)
  })
})

describe('PushSubscription', () => {
  it('has a unique endpoint', async () => {
    const a = await user('push-a')
    const b = await user('push-b')
    const endpoint = `https://push.example.invalid/${RUN}`
    await prisma.pushSubscription.create({
      data: { userId: a.id, endpoint, p256dh: 'p', auth: 'a', userAgent: 'jest' },
    })
    await expect(
      prisma.pushSubscription.create({
        data: { userId: b.id, endpoint, p256dh: 'p2', auth: 'a2' },
      })
    ).rejects.toMatchObject({ code: 'P2002' })
  })
})

describe('Notification.category', () => {
  it('stores a category and defaults to system', async () => {
    const u = await user('notif')
    const withCat = await prisma.notification.create({
      data: { userId: u.id, type: 'event', title: 't', message: 'm', category: 'courses' },
    })
    expect(withCat.category).toBe('courses')
    const without = await prisma.notification.create({
      data: { userId: u.id, type: 'system', title: 't', message: 'm' },
    })
    expect(without.category).toBe('system')
  })
})

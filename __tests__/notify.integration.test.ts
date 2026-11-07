/**
 * @jest-environment node
 */

/**
 * notify(): in-app row always, email/push per preference, against real Postgres.
 * Email and web-push senders are mocked; getIdentity is real (users have no
 * sealed record, so it falls back to the user row's email).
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

const sendNotificationEmail = jest.fn()
jest.mock('@/lib/email', () => ({
  sendNotificationEmail: (arg: unknown) => sendNotificationEmail(arg),
}))

const sendPush = jest.fn()
const isPushConfigured = jest.fn()
jest.mock('@/lib/notifications/webpush', () => ({
  sendPush: (...a: unknown[]) => sendPush(...a),
  isPushConfigured: () => isPushConfigured(),
}))

/* eslint-disable @typescript-eslint/no-var-requires */
const { prisma } = require('@/lib/prisma')
const { notify, notifyMany } = require('@/lib/notifications/notify')
/* eslint-enable @typescript-eslint/no-var-requires */

const RUN = Date.now()
let sequence = 0

async function user(): Promise<{ id: string; email: string }> {
  sequence += 1
  return prisma.user.create({
    data: {
      email: `notify-${RUN}-${sequence}@test.invalid`,
      firstName: 'Fixture',
      lastName: 'Person',
    },
    select: { id: true, email: true },
  })
}

async function subscribe(userId: string, tag: string) {
  return prisma.pushSubscription.create({
    data: { userId, endpoint: `https://push.invalid/${RUN}/${tag}`, p256dh: 'p', auth: 'a' },
  })
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) {
    throw new Error(`connected to ${rows[0].current_database}, refusing to write`)
  }
})

beforeEach(() => {
  sendNotificationEmail.mockReset().mockResolvedValue(undefined)
  sendPush.mockReset().mockResolvedValue({ ok: true, gone: false })
  isPushConfigured.mockReset().mockReturnValue(true)
  jest.spyOn(console, 'warn').mockImplementation(() => undefined)
})

afterEach(() => {
  jest.restoreAllMocks()
})

afterAll(async () => {
  await prisma.$disconnect()
})

const base = { title: 'Hello there', message: 'Body text', link: '/dashboard' }

describe('notify', () => {
  it('always creates the in-app row, even when email and push both throw', async () => {
    const u = await user()
    await prisma.notificationPreference.create({
      data: { userId: u.id, category: 'group', email: true, push: true },
    })
    await subscribe(u.id, `throw-${u.id}`)
    sendNotificationEmail.mockRejectedValue(new Error('smtp down'))
    sendPush.mockRejectedValue(new Error('push down'))

    await expect(notify({ userId: u.id, category: 'group', ...base })).resolves.toBeUndefined()

    const rows = await prisma.notification.findMany({ where: { userId: u.id } })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      category: 'group',
      title: 'Hello there',
      link: '/dashboard',
      isRead: false,
    })
    expect(sendNotificationEmail).toHaveBeenCalled()
    expect(sendPush).toHaveBeenCalled()
  })

  it('does not send email when the preference disables it', async () => {
    const u = await user()
    await prisma.notificationPreference.create({
      data: { userId: u.id, category: 'billing', email: false, push: false },
    })
    await notify({ userId: u.id, category: 'billing', ...base })
    expect(sendNotificationEmail).not.toHaveBeenCalled()
    expect(await prisma.notification.count({ where: { userId: u.id } })).toBe(1)
  })

  it('sends email to the identity email when enabled', async () => {
    const u = await user()
    await prisma.notificationPreference.create({
      data: { userId: u.id, category: 'community', email: true, push: false },
    })
    await notify({ userId: u.id, category: 'community', ...base })
    expect(sendNotificationEmail).toHaveBeenCalledTimes(1)
    expect(sendNotificationEmail).toHaveBeenCalledWith({
      to: u.email,
      title: base.title,
      message: base.message,
      link: base.link,
      // Passed through so the mail is labelled, and so announcements can take
      // Mailtrap's bulk stream (src/lib/email.ts).
      category: 'community',
    })
  })

  it('falls back to DEFAULT_PREFS when there is no preference row', async () => {
    const u = await user()
    await notify({ userId: u.id, category: 'announcements', ...base }) // default email on
    expect(sendNotificationEmail).toHaveBeenCalledTimes(1)
    sendNotificationEmail.mockClear()
    await notify({ userId: u.id, category: 'chat', ...base }) // default email off
    expect(sendNotificationEmail).not.toHaveBeenCalled()
    expect(await prisma.notification.count({ where: { userId: u.id } })).toBe(2)
  })

  it('honours a preference row left under a retired category name', async () => {
    // `sales` was split into `store` + `earnings` in Slice 23. Somebody who
    // had turned `sales` email OFF must not have it back ON just because
    // `store` defaults to on -- the rename would otherwise reverse a choice
    // they made (see RETIRED_CATEGORIES).
    const u = await user()
    await prisma.notificationPreference.create({
      data: { userId: u.id, category: 'sales', email: false, push: false },
    })
    await notify({ userId: u.id, category: 'store', ...base })
    expect(sendNotificationEmail).not.toHaveBeenCalled()
    expect(await prisma.notification.count({ where: { userId: u.id } })).toBe(1)
  })

  it('prefers the current category row over the retired one', async () => {
    const u = await user()
    await prisma.notificationPreference.createMany({
      data: [
        { userId: u.id, category: 'sales', email: false, push: false },
        { userId: u.id, category: 'store', email: true, push: false },
      ],
    })
    await notify({ userId: u.id, category: 'store', ...base })
    expect(sendNotificationEmail).toHaveBeenCalledTimes(1)
  })

  it('keeps an inAppOnly notice out of email and push whatever the preference says', async () => {
    // The channel, not the wording, is the protection for a notice whose mere
    // existence discloses something (lib/counselor/case-handoff.ts).
    const u = await user()
    isPushConfigured.mockReturnValue(true)
    await prisma.notificationPreference.create({
      data: { userId: u.id, category: 'support', email: true, push: true },
    })
    await prisma.pushSubscription.create({
      data: { userId: u.id, endpoint: `https://push.test/${u.id}`, p256dh: 'k', auth: 'a' },
    })
    await notify({ userId: u.id, category: 'support', channels: 'inAppOnly', ...base })
    expect(sendNotificationEmail).not.toHaveBeenCalled()
    expect(sendPush).not.toHaveBeenCalled()
    expect(await prisma.notification.count({ where: { userId: u.id } })).toBe(1)
  })

  it('pushes to each subscription with a PHI-free payload when enabled', async () => {
    const u = await user()
    await prisma.notificationPreference.create({
      data: { userId: u.id, category: 'chat', email: false, push: true },
    })
    const sub = await subscribe(u.id, `ok-${u.id}`)
    await notify({ userId: u.id, category: 'chat', ...base })
    expect(sendPush).toHaveBeenCalledTimes(1)
    const [target, payload] = sendPush.mock.calls[0]
    expect(target).toMatchObject({ endpoint: sub.endpoint, p256dh: 'p', auth: 'a' })
    expect(payload).toEqual({ title: base.title, message: base.message, url: base.link })
    expect(await prisma.pushSubscription.count({ where: { id: sub.id } })).toBe(1)
  })

  it('prunes a subscription the push service reports as gone', async () => {
    const u = await user()
    await prisma.notificationPreference.create({
      data: { userId: u.id, category: 'chat', email: false, push: true },
    })
    const dead = await subscribe(u.id, `dead-${u.id}`)
    const live = await subscribe(u.id, `live-${u.id}`)
    sendPush.mockImplementation(async (s: { endpoint: string }) =>
      s.endpoint === dead.endpoint ? { ok: false, gone: true } : { ok: true, gone: false }
    )
    await notify({ userId: u.id, category: 'chat', ...base })
    expect(await prisma.pushSubscription.count({ where: { id: dead.id } })).toBe(0)
    expect(await prisma.pushSubscription.count({ where: { id: live.id } })).toBe(1)
  })

  it('makes no push attempt when push is not configured', async () => {
    const u = await user()
    await prisma.notificationPreference.create({
      data: { userId: u.id, category: 'chat', email: false, push: true },
    })
    await subscribe(u.id, `unconf-${u.id}`)
    isPushConfigured.mockReturnValue(false)
    await notify({ userId: u.id, category: 'chat', ...base })
    expect(sendPush).not.toHaveBeenCalled()
    expect(await prisma.notification.count({ where: { userId: u.id } })).toBe(1)
  })
})

describe('notifyMany', () => {
  it('creates an in-app row for every user, even when one user is invalid', async () => {
    const users = await Promise.all([user(), user(), user()])
    const ids = users.map((u) => u.id)
    await expect(
      notifyMany([...ids, 'does-not-exist'], { category: 'announcements', ...base })
    ).resolves.toBeUndefined()
    for (const id of ids) {
      expect(
        await prisma.notification.count({ where: { userId: id, category: 'announcements' } })
      ).toBe(1)
    }
  })
})

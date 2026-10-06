/**
 * @jest-environment node
 */
export {}

const setVapidDetails = jest.fn()
const sendNotification = jest.fn()

jest.mock('web-push', () => ({
  __esModule: true,
  default: {
    setVapidDetails: (...a: unknown[]) => setVapidDetails(...a),
    sendNotification: (...a: unknown[]) => sendNotification(...a),
  },
}))

const KEYS = ['VAPID_SUBJECT', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY'] as const
const saved: Record<string, string | undefined> = {}

function load(): typeof import('@/lib/notifications/webpush') {
  let mod: typeof import('@/lib/notifications/webpush') | undefined
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    mod = require('@/lib/notifications/webpush')
  })
  return mod as typeof import('@/lib/notifications/webpush')
}

function setEnv() {
  process.env.VAPID_SUBJECT = 'mailto:test@example.invalid'
  process.env.VAPID_PUBLIC_KEY = 'test-public'
  process.env.VAPID_PRIVATE_KEY = 'test-private'
}

const sub = { endpoint: 'https://push.example.invalid/x', p256dh: 'p', auth: 'a' }

beforeEach(() => {
  for (const k of KEYS) {
    saved[k] = process.env[k]
    delete process.env[k]
  }
  setVapidDetails.mockReset()
  sendNotification.mockReset()
})

afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k]
    else process.env[k] = saved[k]
  }
})

describe('isPushConfigured', () => {
  it('is false when the env is unset', () => {
    expect(load().isPushConfigured()).toBe(false)
  })

  it('is false when only some vars are set', () => {
    process.env.VAPID_SUBJECT = 'mailto:test@example.invalid'
    expect(load().isPushConfigured()).toBe(false)
  })

  it('is true when all three are set', () => {
    setEnv()
    expect(load().isPushConfigured()).toBe(true)
  })
})

describe('sendPush', () => {
  it('does not send and reports not-ok when unconfigured', async () => {
    const r = await load().sendPush(sub, { title: 't' })
    expect(r).toEqual({ ok: false, gone: false })
    expect(sendNotification).not.toHaveBeenCalled()
  })

  it('sends, initialising VAPID once', async () => {
    setEnv()
    sendNotification.mockResolvedValue({ statusCode: 201 })
    const m = load()
    expect(await m.sendPush(sub, { title: 't' })).toEqual({ ok: true, gone: false })
    await m.sendPush(sub, { title: 't2' })
    expect(setVapidDetails).toHaveBeenCalledTimes(1)
    expect(setVapidDetails).toHaveBeenCalledWith(
      'mailto:test@example.invalid',
      'test-public',
      'test-private'
    )
    expect(sendNotification).toHaveBeenCalledWith(
      { endpoint: sub.endpoint, keys: { p256dh: 'p', auth: 'a' } },
      JSON.stringify({ title: 't' }),
      { TTL: 86400, timeout: 10000 }
    )
  })

  it.each([404, 410])('maps a %s rejection to gone', async (statusCode) => {
    setEnv()
    sendNotification.mockRejectedValue({ statusCode })
    expect(await load().sendPush(sub, {})).toEqual({ ok: false, gone: true })
  })

  it('maps a 500 to not-ok, not gone, without throwing', async () => {
    setEnv()
    sendNotification.mockRejectedValue({ statusCode: 500 })
    expect(await load().sendPush(sub, {})).toEqual({ ok: false, gone: false })
  })

  it('maps a non-HTTP error to not-ok, not gone', async () => {
    setEnv()
    sendNotification.mockRejectedValue(new Error('network'))
    expect(await load().sendPush(sub, {})).toEqual({ ok: false, gone: false })
  })
})

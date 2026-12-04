/**
 * @jest-environment node
 */
// Makes this file a module. Without a top-level import or export a test file
// is a script, and its top-level declarations share one global scope with
// every other script-shaped test file, so two of them declaring the same
// name is a tsc error in a file neither author touched.
export {}

const constructed: Array<Record<string, unknown>> = []
const sent: unknown[] = []
jest.mock('mailtrap', () => ({
  MailtrapClient: jest.fn().mockImplementation((config: Record<string, unknown>) => {
    constructed.push(config)
    return { config, send: jest.fn(async (mail: unknown) => { sent.push(mail); return { success: true, message_ids: ['m1'] } }) }
  }),
}))

/**
 * Mailtrap is how MyVow sends mail once MAILTRAP_API_TOKEN is set. These pin
 * the configuration contract (src/lib/mailtrap.ts) and the one thing that
 * matters most about sendEmail: that it really goes through Mailtrap outside a
 * test run, on the right stream, from the right sender.
 */
const ORIGINAL = { ...process.env }
beforeEach(() => {
  constructed.length = 0
  sent.length = 0
  for (const k of Object.keys(process.env)) if (k.startsWith('MAILTRAP_') || k.endsWith('EMAIL_FROM')) delete process.env[k]
})
afterAll(() => {
  process.env = ORIGINAL
})

describe('src/lib/mailtrap.ts', () => {
  function load() {
    let mod!: typeof import('@/lib/mailtrap')
    jest.isolateModules(() => {
      mod = require('@/lib/mailtrap')
    })
    return mod
  }

  it('is off without a token', () => {
    const m = load()
    expect(m.mailtrapEnabled()).toBe(false)
    expect(m.mailtrapClient()).toBeNull()
  })

  it('builds a transactional and a separate bulk client from the one token', () => {
    process.env.MAILTRAP_API_TOKEN = 'tok'
    const m = load()
    m.mailtrapClient('transactional')
    m.mailtrapClient('bulk')
    expect(constructed).toEqual([
      expect.objectContaining({ token: 'tok', bulk: false, sandbox: false }),
      expect.objectContaining({ token: 'tok', bulk: true, sandbox: false }),
    ])
  })

  it('routes everything to one test inbox in sandbox mode', () => {
    process.env.MAILTRAP_API_TOKEN = 'tok'
    process.env.MAILTRAP_USE_SANDBOX = 'true'
    process.env.MAILTRAP_INBOX_ID = '42'
    const m = load()
    m.mailtrapClient('bulk')
    expect(constructed[0]).toEqual(expect.objectContaining({ sandbox: true, testInboxId: 42, bulk: false }))
  })

  it('refuses sandbox mode without an inbox id rather than sending for real', () => {
    process.env.MAILTRAP_API_TOKEN = 'tok'
    process.env.MAILTRAP_USE_SANDBOX = 'true'
    expect(() => load().mailtrapClient()).toThrow(/MAILTRAP_INBOX_ID/)
  })

  it('parses the display-name sender form the project uses', () => {
    const m = load()
    expect(m.parseAddress('MyVow <hello@myvow.online>')).toEqual({ name: 'MyVow', email: 'hello@myvow.online' })
    expect(m.parseAddress('"My Vow" <a@b.co>')).toEqual({ name: 'My Vow', email: 'a@b.co' })
    expect(m.parseAddress('a@b.co')).toEqual({ email: 'a@b.co' })
  })

  it('needs the account and the list before the newsletter can take anyone', () => {
    process.env.MAILTRAP_API_TOKEN = 'tok'
    expect(load().newsletterConfigured()).toBe(false)
    process.env.MAILTRAP_ACCOUNT_ID = '1'
    process.env.MAILTRAP_NEWSLETTER_LIST_ID = '7'
    expect(load().newsletterConfigured()).toBe(true)
  })
})

describe('sendEmail through Mailtrap', () => {
  // sendEmail never uses Mailtrap inside Jest (it must not reach the network),
  // so this one test loads it as production would: without JEST_WORKER_ID.
  function loadEmailOutsideJest() {
    const worker = process.env.JEST_WORKER_ID
    delete process.env.JEST_WORKER_ID
    let mod!: typeof import('@/lib/email')
    try {
      jest.isolateModules(() => {
        mod = require('@/lib/email')
      })
    } finally {
      process.env.JEST_WORKER_ID = worker
    }
    return mod
  }

  it('sends transactional mail from EMAIL_FROM with reply-to and a category', async () => {
    process.env.MAILTRAP_API_TOKEN = 'tok'
    process.env.EMAIL_FROM = 'MyVow <hello@myvow.online>'
    const { sendEmail } = loadEmailOutsideJest()
    await sendEmail({ to: 'm@example.invalid', subject: 'S', html: '<p>h</p>', replyTo: 'r@example.invalid', category: 'Test' })
    expect(constructed[0]).toEqual(expect.objectContaining({ bulk: false }))
    expect(sent[0]).toEqual({
      from: { name: 'MyVow', email: 'hello@myvow.online' },
      to: [{ email: 'm@example.invalid' }],
      subject: 'S',
      html: '<p>h</p>',
      reply_to: { email: 'r@example.invalid' },
      category: 'Test',
    })
  })

  it('sends announcements on the bulk stream from the marketing sender', async () => {
    process.env.MAILTRAP_API_TOKEN = 'tok'
    process.env.EMAIL_FROM = 'MyVow <hello@myvow.online>'
    process.env.MARKETING_EMAIL_FROM = 'MyVow News <news@myvow.online>'
    const { sendNotificationEmail } = loadEmailOutsideJest()
    await sendNotificationEmail({ to: 'm@example.invalid', title: 'T', message: 'M', category: 'announcements' })
    expect(constructed[0]).toEqual(expect.objectContaining({ bulk: true }))
    expect(sent[0]).toEqual(
      expect.objectContaining({
        from: { name: 'MyVow News', email: 'news@myvow.online' },
        category: 'Notification: announcements',
      })
    )
  })

  it('counts Mailtrap as a configured mail service, so sign-in codes are sent', () => {
    process.env.MAILTRAP_API_TOKEN = 'tok'
    const saved = process.env.SMTP_HOST
    delete process.env.SMTP_HOST
    expect(loadEmailOutsideJest().mailDeliveryConfigured()).toBe(true)
    process.env.SMTP_HOST = saved
  })
})

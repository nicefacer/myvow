const sendVerificationCodeEmail = jest.fn()
const getIdentity = jest.fn()

jest.mock('@/lib/email', () => ({ sendVerificationCodeEmail: (...a: unknown[]) => sendVerificationCodeEmail(...a) }))
jest.mock('@/lib/identity', () => ({ getIdentity: (...a: unknown[]) => getIdentity(...a) }))

import { deliverCode, smsConfigured } from '@/lib/auth-code-delivery'

const EXPIRES = new Date('2026-10-15T12:05:00.000Z')

beforeEach(() => {
  jest.clearAllMocks()
  delete process.env.SMS_PROVIDER_URL
  getIdentity.mockResolvedValue({
    email: 'member@example.test',
    firstName: 'Ada',
    lastName: 'Lovelace',
    phone: '+15551230000',
  })
  sendVerificationCodeEmail.mockResolvedValue(undefined)
})

describe('deliverCode', () => {
  it('sends the code to the identity email', async () => {
    const result = await deliverCode({
      userId: 'u1',
      code: '123456',
      purpose: 'LOGIN',
      expiresAt: EXPIRES,
    })
    expect(result.channels).toEqual(['email'])
    expect(sendVerificationCodeEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'member@example.test', code: '123456' })
    )
  })

  // A step-up code is not a sign-in code, and the mail has to know which it is.
  it.each(['LOGIN', 'STEP_UP'] as const)('tells the mail what the %s code is for', async (purpose) => {
    await deliverCode({ userId: 'u1', code: '123456', purpose, expiresAt: EXPIRES })
    expect(sendVerificationCodeEmail).toHaveBeenCalledWith(expect.objectContaining({ purpose }))
  })

  // Review Focus 2: a silent mail failure leaves the member watching a
  // countdown for a message that was never sent.
  it('throws when the only channel fails, rather than reporting success', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {})
    sendVerificationCodeEmail.mockRejectedValue(new Error('SMTP_HOST is not set'))
    await expect(
      deliverCode({ userId: 'u1', code: '123456', purpose: 'LOGIN', expiresAt: EXPIRES })
    ).rejects.toThrow(/could not be sent/i)
    spy.mockRestore()
  })

  it('throws when the account has no identity to send to', async () => {
    getIdentity.mockResolvedValue(null)
    await expect(
      deliverCode({ userId: 'u1', code: '123456', purpose: 'LOGIN', expiresAt: EXPIRES })
    ).rejects.toThrow(/could not be sent/i)
    expect(sendVerificationCodeEmail).not.toHaveBeenCalled()
  })

  it('never puts the code in the thrown error', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {})
    sendVerificationCodeEmail.mockRejectedValue(new Error('nope'))
    await expect(
      deliverCode({ userId: 'u1', code: '123456', purpose: 'LOGIN', expiresAt: EXPIRES })
    ).rejects.not.toThrow(/123456/)
    spy.mockRestore()
  })

  it('reads the phone through the identity reader, never off User', async () => {
    await deliverCode({ userId: 'u1', code: '123456', purpose: 'LOGIN', expiresAt: EXPIRES })
    expect(getIdentity).toHaveBeenCalledWith('u1')
  })
})

describe('smsConfigured', () => {
  it('is false with no provider configured, so email is the only channel', () => {
    expect(smsConfigured()).toBe(false)
  })

  it('is true once a provider is configured', () => {
    process.env.SMS_PROVIDER_URL = 'https://sms.example.test/send'
    expect(smsConfigured()).toBe(true)
  })
})

describe('deliverCode details', () => {
  it('states the lifetime the store actually enforces', async () => {
    await deliverCode({ userId: 'u1', code: '123456', purpose: 'LOGIN', expiresAt: EXPIRES })
    expect(sendVerificationCodeEmail).toHaveBeenCalledWith(expect.objectContaining({ minutes: 5 }))
  })

  // The mocked error must NAME the address, as a real SMTP rejection does
  // ("550 ... <addr> unknown"). A message that never contained it would make the
  // not.toContain below pass against code that logged the address verbatim.
  it('logs a delivery failure without the code or the address', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {})
    sendVerificationCodeEmail.mockRejectedValue(
      new Error('550 5.1.1 <member@example.test> unknown user, rejected 123456')
    )
    await expect(
      deliverCode({ userId: 'u1', code: '123456', purpose: 'LOGIN', expiresAt: EXPIRES })
    ).rejects.toThrow()
    const logged = JSON.stringify(spy.mock.calls)
    // The provider's text survives, so whoever is on call can still act on it.
    expect(logged).toContain('550 5.1.1')
    expect(logged).toContain('unknown user')
    expect(logged).not.toContain('123456')
    expect(logged).not.toContain('member@example.test')
    spy.mockRestore()
  })

  it('redacts the address however the provider cases it', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {})
    sendVerificationCodeEmail.mockRejectedValue(new Error('550 <MEMBER@Example.Test> unknown'))
    await expect(
      deliverCode({ userId: 'u1', code: '123456', purpose: 'LOGIN', expiresAt: EXPIRES })
    ).rejects.toThrow()
    expect(JSON.stringify(spy.mock.calls).toLowerCase()).not.toContain('member@example.test')
    spy.mockRestore()
  })

  it('redacts the phone number from an sms provider error', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {})
    process.env.SMS_PROVIDER_URL = 'https://sms.example.test/send'
    const realFetch = global.fetch
    global.fetch = jest
      .fn()
      .mockRejectedValue(new Error('provider refused to +15551230000: 123456')) as unknown as typeof fetch
    try {
      await deliverCode({ userId: 'u1', code: '123456', purpose: 'LOGIN', expiresAt: EXPIRES })
      const logged = JSON.stringify(spy.mock.calls)
      expect(logged).toContain('provider refused')
      expect(logged).not.toContain('+15551230000')
      expect(logged).not.toContain('123456')
    } finally {
      global.fetch = realFetch
      spy.mockRestore()
    }
  })

  // A provider (SMTP or HTTP) that rejects a message can quote it back in the
  // error, and the message is the code. The log must keep the provider text so
  // whoever is on call can act on it, but never the code.
  it('scrubs the code out of a provider error before logging it (email)', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {})
    sendVerificationCodeEmail.mockRejectedValue(
      new Error('550 rejected: <p>Your code is 123456</p> is not deliverable')
    )
    await expect(
      deliverCode({ userId: 'u1', code: '123456', purpose: 'LOGIN', expiresAt: EXPIRES })
    ).rejects.toThrow()
    const logged = JSON.stringify(spy.mock.calls)
    expect(logged).toContain('550 rejected')
    expect(logged).toContain('is not deliverable')
    expect(logged).not.toContain('123456')
    spy.mockRestore()
  })

  it('scrubs the code out of a provider error before logging it (sms)', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {})
    process.env.SMS_PROVIDER_URL = 'https://sms.example.test/send'
    sendVerificationCodeEmail.mockResolvedValue(undefined)
    const realFetch = global.fetch
    global.fetch = jest
      .fn()
      .mockRejectedValue(new Error('provider refused body "123456 is your MyVow verification code"')) as unknown as typeof fetch
    try {
      const result = await deliverCode({ userId: 'u1', code: '123456', purpose: 'LOGIN', expiresAt: EXPIRES })
      expect(result.channels).toEqual(['email'])
      const logged = JSON.stringify(spy.mock.calls)
      expect(logged).toContain('provider refused body')
      expect(logged).not.toContain('123456')
    } finally {
      global.fetch = realFetch
      spy.mockRestore()
    }
  })

  it('reaches the member by sms too when a provider is configured', async () => {
    process.env.SMS_PROVIDER_URL = 'https://sms.example.test/send'
    const fetchMock = jest.fn().mockResolvedValue({ ok: true, status: 200 })
    const realFetch = global.fetch
    global.fetch = fetchMock as unknown as typeof fetch
    try {
      const result = await deliverCode({ userId: 'u1', code: '123456', purpose: 'LOGIN', expiresAt: EXPIRES })
      expect(result.channels).toEqual(['email', 'sms'])
      expect(fetchMock).toHaveBeenCalledTimes(1)
    } finally {
      global.fetch = realFetch
    }
  })

  it('still succeeds on sms alone when email fails, and still throws when both fail', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {})
    process.env.SMS_PROVIDER_URL = 'https://sms.example.test/send'
    sendVerificationCodeEmail.mockRejectedValue(new Error('smtp down'))
    const realFetch = global.fetch
    try {
      global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 200 }) as unknown as typeof fetch
      const result = await deliverCode({ userId: 'u1', code: '123456', purpose: 'LOGIN', expiresAt: EXPIRES })
      expect(result.channels).toEqual(['sms'])

      global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 502 }) as unknown as typeof fetch
      await expect(
        deliverCode({ userId: 'u1', code: '123456', purpose: 'LOGIN', expiresAt: EXPIRES })
      ).rejects.toThrow(/could not be sent/i)
    } finally {
      global.fetch = realFetch
      spy.mockRestore()
    }
  })
})

describe('development echo', () => {
  const saved = {
    NODE_ENV: process.env.NODE_ENV,
    AUTH_CODE_DEV_ECHO: process.env.AUTH_CODE_DEV_ECHO,
    SMTP_HOST: process.env.SMTP_HOST,
  }
  const env = process.env as Record<string, string | undefined>
  let warn: jest.SpyInstance
  let error: jest.SpyInstance

  beforeEach(() => {
    delete env.SMTP_HOST
    delete env.AUTH_CODE_DEV_ECHO
    env.NODE_ENV = 'development'
    // With no SMTP the real mailer refuses; model that here.
    sendVerificationCodeEmail.mockRejectedValue(new Error('SMTP_HOST is not set'))
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    error = jest.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    warn.mockRestore()
    error.mockRestore()
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete env[key]
      else env[key] = value
    }
  })

  const run = () =>
    deliverCode({ userId: 'u1', code: '123456', purpose: 'LOGIN', expiresAt: EXPIRES })

  it('echoes when the flag is set, outside production, with no SMTP', async () => {
    env.AUTH_CODE_DEV_ECHO = '1'
    const result = await run()
    expect(result.channels).toEqual(['dev-echo'])
    const line = String(warn.mock.calls[0][0])
    expect(line).toContain('DEV ECHO')
    expect(line).toContain('u1')
    expect(line).toContain('123456')
    expect(line).not.toContain('member@example.test')
  })

  it('does not echo in production even with the flag set, and still throws', async () => {
    env.AUTH_CODE_DEV_ECHO = '1'
    env.NODE_ENV = 'production'
    await expect(run()).rejects.toThrow(/could not be sent/i)
    expect(warn).not.toHaveBeenCalled()
  })

  it('does not echo when the flag is unset, and still throws', async () => {
    await expect(run()).rejects.toThrow(/could not be sent/i)
    expect(warn).not.toHaveBeenCalled()
  })

  it('does not echo when SMTP is configured', async () => {
    env.AUTH_CODE_DEV_ECHO = '1'
    env.SMTP_HOST = 'smtp.example.test'
    await expect(run()).rejects.toThrow(/could not be sent/i)
    expect(warn).not.toHaveBeenCalled()
  })
})

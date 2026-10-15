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

  // Review Focus 2: a silent mail failure leaves the member watching a
  // countdown for a message that was never sent.
  it('throws when the only channel fails, rather than reporting success', async () => {
    sendVerificationCodeEmail.mockRejectedValue(new Error('SMTP_HOST is not set'))
    await expect(
      deliverCode({ userId: 'u1', code: '123456', purpose: 'LOGIN', expiresAt: EXPIRES })
    ).rejects.toThrow(/could not be sent/i)
  })

  it('throws when the account has no identity to send to', async () => {
    getIdentity.mockResolvedValue(null)
    await expect(
      deliverCode({ userId: 'u1', code: '123456', purpose: 'LOGIN', expiresAt: EXPIRES })
    ).rejects.toThrow(/could not be sent/i)
    expect(sendVerificationCodeEmail).not.toHaveBeenCalled()
  })

  it('never puts the code in the thrown error', async () => {
    sendVerificationCodeEmail.mockRejectedValue(new Error('nope'))
    await expect(
      deliverCode({ userId: 'u1', code: '123456', purpose: 'LOGIN', expiresAt: EXPIRES })
    ).rejects.not.toThrow(/123456/)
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

  it('logs a delivery failure without the code or the address', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {})
    sendVerificationCodeEmail.mockRejectedValue(new Error('SMTP_HOST is not set'))
    await expect(
      deliverCode({ userId: 'u1', code: '123456', purpose: 'LOGIN', expiresAt: EXPIRES })
    ).rejects.toThrow()
    const logged = JSON.stringify(spy.mock.calls)
    expect(logged).toContain('SMTP_HOST is not set')
    expect(logged).not.toContain('123456')
    expect(logged).not.toContain('member@example.test')
    spy.mockRestore()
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

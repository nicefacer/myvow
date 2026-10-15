const sendMail = jest.fn()

jest.mock('nodemailer', () => ({
  __esModule: true,
  default: { createTransport: () => ({ sendMail: (...a: unknown[]) => sendMail(...a) }) },
}))

import { sendVerificationCodeEmail } from '@/lib/email'

beforeEach(() => {
  jest.clearAllMocks()
  sendMail.mockResolvedValue(undefined)
})

afterEach(() => {
  delete process.env.SMTP_HOST
})

describe('sendVerificationCodeEmail', () => {
  // sendEmail returns quietly when SMTP_HOST is unset; that must not read as
  // a delivered code.
  it('rejects when SMTP is not configured instead of pretending it sent', async () => {
    delete process.env.SMTP_HOST
    const log = jest.spyOn(console, 'log').mockImplementation(() => {})
    await expect(
      sendVerificationCodeEmail({ to: 'member@example.test', code: '123456', minutes: 5 })
    ).rejects.toThrow(/SMTP_HOST/)
    expect(sendMail).not.toHaveBeenCalled()
    expect(JSON.stringify(log.mock.calls)).not.toContain('123456')
    log.mockRestore()
  })

  it('puts the code in the body only, never the subject', async () => {
    process.env.SMTP_HOST = 'smtp.example.test'
    await sendVerificationCodeEmail({ to: 'member@example.test', code: '123456', minutes: 5 })
    const sent = sendMail.mock.calls[0][0]
    expect(sent.to).toBe('member@example.test')
    expect(sent.subject).not.toContain('123456')
    expect(sent.html).toContain('123456')
    expect(sent.html).toContain('expires in 5 minutes')
    expect(sent.html).not.toMatch(/href=/i)
  })
})
